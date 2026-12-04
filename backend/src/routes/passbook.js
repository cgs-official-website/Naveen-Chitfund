import express from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errorHandler.js';
import { validateBody } from '../utils/validate.js';
import { buildPassbook, buildReceipt } from '../services/passbookService.js';
import { renderStatementPdf, renderReceiptPdf } from '../services/passbookPdf.js';

const router = express.Router();

// Download links are short-lived and signed with a key derived from (but different to) the login
// secret, so a download token can never be used as a login token.
const linkSecret = () => `${process.env.JWT_SECRET || 'chittech_default_jwt_secret_2026'}:passbook-pdf`;
const LINK_TTL_SECONDS = 300;

const linkSchema = z
    .object({
        type: z.enum(['statement', 'receipt']),
        paymentId: z.string().uuid().optional(),
    })
    .refine((v) => v.type !== 'receipt' || Boolean(v.paymentId), {
        message: 'paymentId is required for a receipt',
    });

const safeName = (s) => String(s || 'chit').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60);

// GET /api/v1/passbook/:subscriptionId  (owner) - full passbook data for one chit
router.get(
    '/:subscriptionId',
    requireAuth,
    asyncHandler(async (req, res) => {
        const data = await buildPassbook(req.user.userId, req.params.subscriptionId);
        res.json({ success: true, data });
    })
);

// POST /api/v1/passbook/:subscriptionId/download-link  (owner) - signed, short-lived PDF link
router.post(
    '/:subscriptionId/download-link',
    requireAuth,
    validateBody(linkSchema),
    asyncHandler(async (req, res) => {
        const { subscriptionId } = req.params;
        const { type, paymentId } = req.body;

        // Fail early (and prove ownership) before handing out a link
        if (type === 'receipt') await buildReceipt(req.user.userId, subscriptionId, paymentId);
        else await buildPassbook(req.user.userId, subscriptionId);

        const token = jwt.sign(
            { purpose: 'passbook_pdf', userId: req.user.userId, subscriptionId, type, paymentId: paymentId || null },
            linkSecret(),
            { expiresIn: LINK_TTL_SECONDS }
        );
        res.json({
            success: true,
            data: { path: `/passbook/download/${token}`, expires_in: LINK_TTL_SECONDS },
        });
    })
);

// GET /api/v1/passbook/download/:token  (token-authenticated, opened in the phone's browser / PDF viewer)
router.get(
    '/download/:token',
    asyncHandler(async (req, res) => {
        let claims;
        try {
            claims = jwt.verify(req.params.token, linkSecret());
        } catch {
            throw new ApiError(401, 'This download link has expired. Please try again from the app.');
        }
        if (claims.purpose !== 'passbook_pdf') throw new ApiError(401, 'Invalid download link');

        let buffer;
        let filename;
        if (claims.type === 'receipt') {
            const data = await buildReceipt(claims.userId, claims.subscriptionId, claims.paymentId);
            buffer = await renderReceiptPdf(data);
            filename = `Receipt_${data.receipt.receipt_no}.pdf`;
        } else {
            const data = await buildPassbook(claims.userId, claims.subscriptionId);
            buffer = await renderStatementPdf(data);
            filename = `Passbook_${safeName(data.group.name)}_Ticket${data.subscription.ticket_number}.pdf`;
        }

        res.set({
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Length': buffer.length,
            'Cache-Control': 'private, no-store',
        });
        res.send(buffer);
    })
);

export default router;
