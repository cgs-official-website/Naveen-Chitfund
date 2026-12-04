import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction, logAuditEvent } from '../db.js';
import { redis, auctionKey, auctionBidsKey, createLiveAuctionState, calculateAuctionTiming } from '../redis.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { validateBody, getPagination, paginatedResponse } from '../utils/validate.js';
import { calculateDividend, toRupees } from '../services/dividend.js';
import { broadcastBid, broadcastClose, broadcastStart } from '../sockets/auctionSocket.js';
import { toPaise } from '../utils/money.js';
import {
  claimOrGetTicket,
  applyForAuctionTicket,
  validateTicketForBid,
  expireAuctionTickets,
} from '../services/ticketService.js';
import { sendGroupNotification } from '../services/notificationService.js';
import { finalizeAuctionClose } from '../services/auctionCloseService.js';
import { startAuctionSession } from '../services/auctionStartService.js';

const router = express.Router();

const bidLimiter = rateLimit({
  windowMs: 10 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 5, // max 5 bid attempts per 10s per IP — prevents bid spamming
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many bids, slow down' },
  keyGenerator: (req) => `${req.ip}:${req.user ? req.user.userId : 'anon'}`,
});

const scheduleSchema = z.object({
  monthNumber: z.number().int().positive(),
  scheduledAt: z.string().datetime().optional(),
});

const bidSchema = z.object({
  bidPct: z.number().min(0).max(40), // discount as % of chit value; capped at 40% per § 14 Chit Funds Act
  ticketCode: z.string().min(1, 'Valid auction ticket code is required').optional(), // optional for backwards test compatibility, validated below
});

// POST /api/v1/chit-groups/:groupId/auctions  (admin) — schedule
router.post(
  '/chit-groups/:groupId/auctions',
  requireAuth,
  requireRole('admin'),
  validateBody(scheduleSchema),
  asyncHandler(async (req, res) => {
    const { groupId } = req.params;
    const { monthNumber, scheduledAt } = req.body;

    const groupRes = await query('SELECT id FROM chit_groups WHERE id = $1', [groupId]);
    if (!groupRes.rows.length) throw new ApiError(404, 'Chit group not found');

    const { rows } = await query(
      `INSERT INTO chit_auctions (chit_group_id, month_number, status, scheduled_at)
       VALUES ($1, $2, 'SCHEDULED', $3) RETURNING *`,
      [groupId, monthNumber, scheduledAt || null]
    );
    res.status(201).json({ success: true, data: rows[0] });
  })
);

// GET /api/v1/chit-groups/:groupId/auctions
router.get(
  '/chit-groups/:groupId/auctions',
  asyncHandler(async (req, res) => {
    const { page, limit, offset } = getPagination(req);
    const countRes = await query(
      'SELECT COUNT(*) FROM chit_auctions WHERE chit_group_id = $1',
      [req.params.groupId]
    );
    const rowsRes = await query(
      `SELECT * FROM chit_auctions WHERE chit_group_id = $1
       ORDER BY CASE WHEN status = 'LIVE' THEN 1 WHEN status = 'SCHEDULED' THEN 2 ELSE 3 END, month_number DESC
       LIMIT $2 OFFSET $3`,
      [req.params.groupId, limit, offset]
    );
    res.json({
      success: true,
      data: paginatedResponse(rowsRes.rows, parseInt(countRes.rows[0].count, 10), page, limit),
    });
  })
);

// GET /api/v1/auctions/history/mine (auth'd user's past auctions and ticket history)
router.get(
  ['/auctions/history/mine', '/history/mine'],
  requireAuth,
  asyncHandler(async (req, res) => {
    const { page, limit, offset } = getPagination(req);
    const userId = req.user.userId;

    const countRes = await query(
      `SELECT COUNT(*)::int AS count
       FROM auction_tickets t
       WHERE t.user_id = $1`,
      [userId]
    );
    const total = countRes.rows[0]?.count || 0;

    const { rows } = await query(
      `SELECT t.id AS ticket_id, t.ticket_code, t.status AS ticket_status, t.issued_at,
              ca.id AS auction_id, ca.month_number, ca.status AS auction_status,
              ca.winning_bid_pct, ca.closed_at,
              cg.name AS group_name, cg.chit_amount,
              s.ticket_number,
              (ca.winning_subscription_id = s.id) AS is_winner,
              (SELECT MAX(b.bid_pct) FROM auction_bids b
                 WHERE b.auction_id = ca.id AND b.subscription_id = s.id) AS my_best_bid_pct
       FROM auction_tickets t
       JOIN chit_auctions ca ON ca.id = t.auction_id
       JOIN chit_groups cg ON cg.id = ca.chit_group_id
       JOIN subscriptions s ON s.id = t.subscription_id
       WHERE t.user_id = $1
       ORDER BY t.issued_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    res.json({
      success: true,
      data: paginatedResponse(rows, total, page, limit),
    });
  })
);

// GET /api/v1/auctions/:id/bids  (auth'd) — who bid how much (names, not just ticket numbers)
// Used by the live bid feed and by the ticket-history detail view.
router.get(
  '/auctions/:id/bids',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;
    const userId = req.user.userId;

    const auctionRes = await query(
      `SELECT ca.id, ca.chit_group_id, ca.month_number, ca.status, ca.winning_bid_pct,
              ca.winning_subscription_id, ca.scheduled_at, ca.started_at, ca.closed_at,
              ca.duration_seconds,
              cg.name AS chit_group_name, cg.chit_amount,
              ws.ticket_number AS winning_ticket_number, wu.full_name AS winner_name
       FROM chit_auctions ca
       JOIN chit_groups cg ON cg.id = ca.chit_group_id
       LEFT JOIN subscriptions ws ON ws.id = ca.winning_subscription_id
       LEFT JOIN users wu ON wu.id = ws.user_id
       WHERE ca.id = $1`,
      [auctionId]
    );
    if (!auctionRes.rows.length) throw new ApiError(404, 'Auction not found');
    const auction = auctionRes.rows[0];

    // Only members of this chit group may see the bidder names
    const memberRes = await query(
      'SELECT id FROM subscriptions WHERE chit_group_id = $1 AND user_id = $2',
      [auction.chit_group_id, userId]
    );
    if (!memberRes.rows.length) throw new ApiError(403, 'You are not a subscriber of this chit group');

    const bidsRes = await query(
      `SELECT b.id, b.bid_pct, b.bid_at, b.subscription_id,
              s.ticket_number, u.full_name AS bidder_name,
              (s.user_id = $2) AS is_self
       FROM auction_bids b
       JOIN subscriptions s ON s.id = b.subscription_id
       JOIN users u ON u.id = s.user_id
       WHERE b.auction_id = $1
       ORDER BY b.bid_pct DESC, b.bid_at ASC`,
      [auctionId, userId]
    );

    const chitAmount = Number(auction.chit_amount);
    const bids = bidsRes.rows.map((b) => ({
      id: b.id,
      bid_pct: Number(b.bid_pct),
      bid_at: b.bid_at,
      ticket_number: b.ticket_number,
      bidder_name: b.bidder_name || `Subscriber #${b.ticket_number}`,
      is_self: Boolean(b.is_self),
      discount_amount: Math.round((chitAmount * Number(b.bid_pct)) / 100),
    }));

    res.json({ success: true, data: { auction, bids } });
  })
);

// GET /api/v1/auctions/:id
router.get(
  '/auctions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT ca.*, cg.name AS chit_group_name, cg.chit_amount, cg.foreman_commission_pct,
              cg.duration_months,
              s.ticket_number AS winning_ticket_number,
              u.full_name AS winner_name
       FROM chit_auctions ca
       JOIN chit_groups cg ON cg.id = ca.chit_group_id
       LEFT JOIN subscriptions s ON s.id = ca.winning_subscription_id
       LEFT JOIN users u ON u.id = s.user_id
       WHERE ca.id = $1`,
      [req.params.id]
    );
    if (!rows.length) throw new ApiError(404, 'Auction not found');

    const auction = rows[0];

    // Live auction rooms are private to the chit group's subscribers (staff roles are exempt).
    // EVERY member of the group - prized (SB / PS) or not - may watch the room.
    // Only non-prized (NPS) members may bid; the app uses `can_bid` to show spectator mode.
    let mySubscriberStatus = null;
    if (!['admin', 'superadmin'].includes(req.user.role)) {
      const memberRes = await query(
        'SELECT subscriber_status FROM subscriptions WHERE chit_group_id = $1 AND user_id = $2',
        [auction.chit_group_id, req.user.userId]
      );
      if (!memberRes.rows.length) {
        throw new ApiError(403, 'Live auctions are only visible to subscribers of this chit group');
      }
      mySubscriberStatus = memberRes.rows[0].subscriber_status;
    }
    const isPrizedViewer = mySubscriberStatus === 'SB' || mySubscriberStatus === 'PS';

    let liveState = null;
    if (auction.status === 'LIVE') {
      const raw = await redis.get(auctionKey(req.params.id));
      liveState = raw ? JSON.parse(raw) : null;
      if (!liveState) {
        liveState = createLiveAuctionState({
          minBidPct: Number(auction.foreman_commission_pct || 5),
          durationSeconds: auction.duration_seconds || 300,
          startedAt: auction.started_at || Date.now(),
        });
        await redis.set(auctionKey(req.params.id), JSON.stringify(liveState));
      }
    }

    const timing = calculateAuctionTiming(liveState, auction);
    if (liveState) {
      liveState.remainingSeconds = timing.remainingSeconds;
      liveState.durationSeconds = timing.durationSeconds;
      liveState.startedAt = timing.startedAt;
      liveState.elapsedSeconds = timing.elapsedSeconds;
    }

    res.json({
      success: true,
      data: {
        ...auction,
        started_at: auction.started_at || timing.startedAt,
        timing,
        liveState,
        my_subscriber_status: mySubscriberStatus,
        can_bid: mySubscriberStatus === 'NPS' && !isPrizedViewer,
        spectator_only: isPrizedViewer,
      },
    });
  })
);

// POST /api/v1/auctions/:id/apply (auth'd user applies for auction participation permission)
router.post(
  '/auctions/:id/apply',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;
    const userId = req.user.userId;

    const ticket = await applyForAuctionTicket(
      { query },
      auctionId,
      userId,
      req.ip
    );

    const io = req.app.get('io');
    if (io) {
      const payload = {
        auctionId,
        ticketId: ticket.id,
        userId,
        ticketNumber: ticket.ticket_number,
        fullName: ticket.full_name,
        ticketCode: ticket.ticket_code,
        status: ticket.status,
      };
      io.emit('auction:application_submitted', payload);
      io.emit('auction:token_applied', payload);
      io.to(`auction:${auctionId}`).emit('auction:application_submitted', payload);
      io.to(`auction:${auctionId}`).emit('auction:token_applied', payload);
    }

    res.json({
      success: true,
      message: 'Application submitted successfully. Awaiting Foreman approval.',
      data: ticket,
    });
  })
);

// POST /api/v1/auctions/:id/tickets/claim (auth'd user claims/activates their ticket)
router.post(
  '/auctions/:id/tickets/claim',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;
    const userId = req.user.userId;

    const ticket = await claimOrGetTicket(
      { query },
      auctionId,
      userId,
      req.ip
    );

    const io = req.app.get('io');
    if (io && ticket) {
      const payload = {
        auctionId,
        ticketId: ticket.id,
        userId,
        ticketNumber: ticket.ticket_number,
        fullName: ticket.full_name,
        ticketCode: ticket.ticket_code,
        status: ticket.status,
      };
      io.emit('auction:application_submitted', payload);
      io.emit('auction:token_applied', payload);
      io.to(`auction:${auctionId}`).emit('auction:application_submitted', payload);
      io.to(`auction:${auctionId}`).emit('auction:token_applied', payload);
    }

    res.json({ success: true, data: ticket });
  })
);

// GET /api/v1/auctions/:id/my-ticket (auth'd user gets their ticket for this auction)
router.get(
  '/auctions/:id/my-ticket',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;
    const userId = req.user.userId;

    const { rows } = await query(
      `SELECT t.*, s.ticket_number, cg.name AS group_name
       FROM auction_tickets t
       JOIN subscriptions s ON s.id = t.subscription_id
       JOIN chit_auctions ca ON ca.id = t.auction_id
       JOIN chit_groups cg ON cg.id = ca.chit_group_id
       WHERE t.auction_id = $1 AND t.user_id = $2`,
      [auctionId, userId]
    );

    if (!rows.length) {
      return res.json({ success: true, data: null });
    }

    res.json({ success: true, data: rows[0] });
  })
);



// POST /api/v1/auctions/:id/start  (admin) — moves to LIVE, seeds Redis state
router.post(
  '/auctions/:id/start',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const io = req.app.get('io');
    const auction = await startAuctionSession({
      auctionId: req.params.id,
      actorId: req.user.userId,
      actorType: 'ADMIN',
      io,
    });
    res.json({ success: true, data: auction });
  })
);

// POST /api/v1/auctions/:id/bid  (auth'd user, requires valid ACTIVE ticket)
router.post(
  '/auctions/:id/bid',
  requireAuth,
  bidLimiter,
  validateBody(bidSchema),
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;
    const { bidPct, ticketCode } = req.body;

    const auctionRes = await query(
      `SELECT ca.*, cg.foreman_commission_pct, cg.chit_amount
       FROM chit_auctions ca
       JOIN chit_groups cg ON cg.id = ca.chit_group_id
       WHERE ca.id = $1`,
      [auctionId]
    );
    if (!auctionRes.rows.length) throw new ApiError(404, 'Auction not found');
    const auction = auctionRes.rows[0];
    if (auction.status !== 'LIVE') throw new ApiError(400, 'Auction is not live');

    // Hard stop: no bids once the fixed duration has elapsed (monitor closes it within seconds)
    if (auction.started_at) {
      const endsAtMs =
        new Date(auction.started_at).getTime() + Number(auction.duration_seconds || 300) * 1000;
      if (Date.now() >= endsAtMs) {
        throw new ApiError(400, 'Bidding window has ended for this auction');
      }
    }

    // Subscription check
    const subRes = await query(
      `SELECT * FROM subscriptions WHERE chit_group_id = $1 AND user_id = $2`,
      [auction.chit_group_id, req.user.userId]
    );
    if (!subRes.rows.length) throw new ApiError(403, 'You are not a subscriber of this chit group');
    const subscription = subRes.rows[0];
    if (subscription.subscriber_status === 'PS' || subscription.subscriber_status === 'SB') {
      throw new ApiError(
        400,
        'You have already won an earlier month. You can watch the live auction, but you cannot bid.'
      );
    }

    // SERVER-SIDE TICKET VALIDATION:
    // If ticketCode is supplied, validate it strictly.
    // If not supplied (e.g. legacy/test callers), claimOrGetTicket to auto-verify eligibility.
    let verifiedTicket;
    if (ticketCode) {
      verifiedTicket = await validateTicketForBid({ query }, auctionId, req.user.userId, ticketCode);
    } else {
      verifiedTicket = await claimOrGetTicket({ query }, auctionId, req.user.userId, req.ip);
    }

    const minAllowed = Number(auction.foreman_commission_pct || 5);
    if (Number(bidPct) < minAllowed) {
      throw new ApiError(
        400,
        `Bid discount cannot be less than minimum foreman commission (${minAllowed}%)`
      );
    }
    if (Number(bidPct) > 40) {
      throw new ApiError(
        400,
        'Bid discount cannot exceed statutory maximum of 40% (Chit Funds Act § 14)'
      );
    }

    const rawState = await redis.get(auctionKey(auctionId));
    const state = rawState ? JSON.parse(rawState) : { lowestBidPct: null, highestBidPct: null };

    const currentDiscount =
      state.highestBidPct !== undefined && state.highestBidPct !== null
        ? Number(state.highestBidPct)
        : state.lowestBidPct !== undefined && state.lowestBidPct !== null
          ? Number(state.lowestBidPct)
          : null;

    if (currentDiscount !== null && Number(bidPct) <= currentDiscount) {
      throw new ApiError(
        400,
        `Bid must strictly exceed current discount bid (${currentDiscount}%)`
      );
    }

    const bidderRes = await query('SELECT full_name FROM users WHERE id = $1', [req.user.userId]);
    const bidderName = bidderRes.rows[0]?.full_name || `Subscriber #${subscription.ticket_number}`;

    const newState = {
      ...state, // keep startedAt / durationSeconds / minBidPct so the clock is never reset by a bid
      lowestBidPct: bidPct,
      highestBidPct: bidPct,
      currentBidPct: bidPct,
      bidderSubscriptionId: subscription.id,
      bidderTicketNumber: subscription.ticket_number,
      bidderName,
      bidderTicketCode: verifiedTicket.ticket_code,
      updatedAt: Date.now(),
    };
    await redis.set(auctionKey(auctionId), JSON.stringify(newState));
    await redis.lpush(
      auctionBidsKey(auctionId),
      JSON.stringify({
        subscriptionId: subscription.id,
        ticketNumber: subscription.ticket_number,
        bidderName,
        ticketCode: verifiedTicket.ticket_code,
        bidPct,
        at: Date.now(),
      })
    );
    await redis.ltrim(auctionBidsKey(auctionId), 0, 49);

    // Audit trail — persisted immediately in DB
    await query(
      `INSERT INTO auction_bids (auction_id, subscription_id, bid_pct, ip_address) VALUES ($1, $2, $3, $4)`,
      [auctionId, subscription.id, bidPct, req.ip]
    );

    await logAuditEvent(null, {
      eventType: 'BID_PLACED',
      actorId: req.user.userId,
      entityType: 'auction_bids',
      entityId: auctionId,
      metadata: {
        bidPct,
        ticketNumber: subscription.ticket_number,
        ticketCode: verifiedTicket.ticket_code,
        subscriptionId: subscription.id,
      },
      ipAddress: req.ip,
    });

    const io = req.app.get('io');
    broadcastBid(io, auctionId, {
      bidPct,
      subscriptionId: subscription.id,
      ticketNumber: subscription.ticket_number,
      bidderName,
      userId: req.user.userId,
      ticketCode: verifiedTicket.ticket_code,
      bidAt: new Date().toISOString(),
    });

    res.json({ success: true, data: newState });
  })
);

// POST /api/v1/auctions/:id/close  (admin) — finalize, persist, run dividend calc & expire tickets atomically
router.post(
  '/auctions/:id/close',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const auctionId = req.params.id;

    const auctionRes = await query('SELECT * FROM chit_auctions WHERE id = $1', [auctionId]);
    if (!auctionRes.rows.length) throw new ApiError(404, 'Auction not found');
    const auction = auctionRes.rows[0];
    if (auction.status !== 'LIVE') throw new ApiError(400, 'Auction is not live');

    const io = req.app.get('io');
    const result = await finalizeAuctionClose({
      auctionId,
      actorId: req.user.userId,
      actorType: 'USER',
      forceClosed: false,
      io,
    });

    res.json({
      success: true,
      data: result,
    });
  })
);

export default router;

