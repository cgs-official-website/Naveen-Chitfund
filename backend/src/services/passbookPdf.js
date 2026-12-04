import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT_NAMES = {
    regular: 'Poppins-Regular.ttf',
    medium: 'Poppins-Medium.ttf',
    semibold: 'Poppins-SemiBold.ttf',
    bold: 'Poppins-Bold.ttf',
};

// Poppins (has the rupee sign) is looked up in backend/assets/fonts first, then in the app's
// frontend/assets/fonts (works when the whole repo is present). If neither exists we fall back to
// the built-in Helvetica, which has no rupee sign, so amounts are written as "Rs." instead.
const FONT_DIR = [
    path.resolve(HERE, '../../assets/fonts'),
    path.resolve(HERE, '../../../frontend/assets/fonts'),
].find((dir) => Object.values(FONT_NAMES).every((f) => fs.existsSync(path.join(dir, f))));

const FONTS = FONT_DIR
    ? Object.fromEntries(Object.entries(FONT_NAMES).map(([k, f]) => [k, path.join(FONT_DIR, f)]))
    : { regular: 'Helvetica', medium: 'Helvetica', semibold: 'Helvetica-Bold', bold: 'Helvetica-Bold' };
const RUPEE = FONT_DIR ? '₹' : 'Rs. ';

const MAROON = '#38000C';
const GOLD = '#B8902A';
const INK = '#1F1A17';
const MUTED = '#6F625A';
const LINE = '#E6DCCB';
const GREEN = '#0E7A4F';
const RED = '#B42318';
const AMBER = '#B7791F';

const inr = (n) =>
    `${RUPEE}${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const fmtDate = (value) => {
    if (!value) return '—';
    const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:30`) : new Date(value);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

const fmtDateTime = (value) =>
    new Date(value).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
    });

const collect = (doc) =>
    new Promise((resolve, reject) => {
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

const newDoc = (title) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: title, Author: 'Naveen Chit Fund' } });
    doc.registerFont('regular', FONTS.regular);
    doc.registerFont('medium', FONTS.medium);
    doc.registerFont('semibold', FONTS.semibold);
    doc.registerFont('bold', FONTS.bold);
    return doc;
};

const pageWidth = (doc) => doc.page.width - doc.page.margins.left - doc.page.margins.right;

function header(doc, title, subtitle) {
    const x = doc.page.margins.left;
    const w = pageWidth(doc);
    doc.rect(x, 40, w, 62).fill(MAROON);
    doc.fillColor('#FFFFFF').font('bold').fontSize(16).text('Naveen Chit Fund', x + 16, 52, { width: w - 32 });
    doc.fillColor('#E8C766').font('medium').fontSize(8).text('NAVEEN CHITS · GOVT REG', x + 16, 72, { width: w - 32, characterSpacing: 1 });
    doc.fillColor('#FFFFFF').font('semibold').fontSize(11).text(title, x + 16, 54, { width: w - 32, align: 'right' });
    if (subtitle) doc.fillColor('#E8C766').font('regular').fontSize(8).text(subtitle, x + 16, 72, { width: w - 32, align: 'right' });
    doc.y = 118;
    doc.x = x;
}

function footer(doc, note) {
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        // writing inside the bottom margin would otherwise make pdfkit add a blank page
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const y = doc.page.height - 34;
        doc.fillColor(MUTED).font('regular').fontSize(7.5);
        doc.text(note, doc.page.margins.left, y, { width: pageWidth(doc) - 60, lineBreak: false });
        doc.text(`Page ${i - range.start + 1} of ${range.count}`, doc.page.margins.left, y, {
            width: pageWidth(doc),
            align: 'right',
            lineBreak: false,
        });
        doc.page.margins.bottom = bottomMargin;
    }
}

function keyValueGrid(doc, items, cols = 3) {
    const x0 = doc.page.margins.left;
    const w = pageWidth(doc);
    const colW = w / cols;
    const rowH = 36;
    const startY = doc.y;
    items.forEach((it, i) => {
        const cx = x0 + (i % cols) * colW;
        const cy = startY + Math.floor(i / cols) * rowH;
        doc.fillColor(MUTED).font('regular').fontSize(7.5).text(it.label.toUpperCase(), cx, cy, { width: colW - 8, characterSpacing: 0.4 });
        doc.fillColor(it.color || INK).font('semibold').fontSize(10).text(String(it.value ?? '—'), cx, cy + 11, { width: colW - 8 });
    });
    doc.y = startY + Math.ceil(items.length / cols) * rowH;
    doc.x = x0;
}

function sectionTitle(doc, text) {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc.moveDown(0.6);
    doc.fillColor(MAROON).font('bold').fontSize(11).text(text, doc.page.margins.left, doc.y);
    const y = doc.y + 2;
    doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.margins.left + pageWidth(doc), y).lineWidth(0.8).strokeColor(GOLD).stroke();
    doc.y = y + 8;
}

/**
 * columns: [{ key, label, width (fraction), align?, color?: (row)=>hex, format?: (row)=>string }]
 */
function table(doc, columns, rows, { emptyText = 'No records yet.', highlight } = {}) {
    const x0 = doc.page.margins.left;
    const w = pageWidth(doc);
    const widths = columns.map((c) => c.width * w);
    const rowH = 20;

    const drawHeader = () => {
        const y = doc.y;
        doc.rect(x0, y, w, 20).fill('#F5EEDF');
        let cx = x0;
        columns.forEach((c, i) => {
            doc.fillColor(MAROON).font('semibold').fontSize(7.5).text(c.label, cx + 5, y + 6, { width: widths[i] - 10, align: c.align || 'left', lineBreak: false });
            cx += widths[i];
        });
        doc.y = y + 20;
    };

    if (!rows.length) {
        doc.fillColor(MUTED).font('regular').fontSize(9).text(emptyText, x0, doc.y + 2);
        doc.moveDown(0.5);
        return;
    }

    drawHeader();
    rows.forEach((row) => {
        if (doc.y + rowH > doc.page.height - 56) {
            doc.addPage();
            doc.y = 50;
            drawHeader();
        }
        const y = doc.y;
        const hl = highlight && highlight(row);
        if (hl) doc.rect(x0, y, w, rowH).fill('#FFF6D8');
        let cx = x0;
        columns.forEach((c, i) => {
            let text = c.format ? c.format(row) : String(row[c.key] ?? '—');
            const color = (c.color && c.color(row)) || INK;
            const fontName = c.bold || hl ? 'semibold' : 'regular';
            const indent = c.indent || 0;
            const avail = widths[i] - 10 - indent;
            let size = 8.5;
            if (c.fit) {
                // keep long values (payment references) on ONE line: shrink the font, then truncate
                doc.font(fontName);
                while (size > 6 && doc.fontSize(size).widthOfString(text) > avail) size -= 0.25;
                if (doc.fontSize(size).widthOfString(text) > avail) {
                    while (text.length > 1 && doc.widthOfString(`${text}…`) > avail) text = text.slice(0, -1);
                    text = `${text}…`;
                }
            }
            doc.fillColor(color).font(fontName).fontSize(size).text(text, cx + 5 + indent, y + 5.5 + (8.5 - size) / 2, {
                width: c.fit ? avail + 4 : avail,
                align: c.align || 'left',
                lineBreak: false,
                ellipsis: !c.fit,
            });
            cx += widths[i];
        });
        doc.moveTo(x0, y + rowH).lineTo(x0 + w, y + rowH).lineWidth(0.4).strokeColor(LINE).stroke();
        doc.y = y + rowH;
    });
    doc.moveDown(0.4);
}

const statusColor = (s) =>
    s === 'PAID' ? GREEN : s === 'OVERDUE' ? RED : s === 'PENDING' ? AMBER : MUTED;

/** Full passbook statement for one chit. */
export async function renderStatementPdf(pb) {
    const doc = newDoc(`Passbook Statement - ${pb.group.name}`);
    const done = collect(doc);

    header(doc, 'PASSBOOK STATEMENT', `Generated ${fmtDateTime(pb.generated_at)}`);

    keyValueGrid(doc, [
        { label: 'Subscriber', value: pb.subscription.subscriber_name },
        { label: 'Chit group', value: pb.group.name },
        { label: 'Ticket / status', value: `#${pb.subscription.ticket_number} · ${pb.subscription.subscriber_status}` },
        { label: 'Chit value', value: inr(pb.group.chit_amount) },
        { label: 'Tenure', value: `${pb.group.duration_months} months` },
        { label: 'Foreman commission', value: `${pb.group.commission_pct}%` },
        ...(pb.group.pso_number ? [{ label: 'PSO number', value: pb.group.pso_number }] : []),
        ...(pb.group.fdr_number ? [{ label: 'FDR number', value: pb.group.fdr_number }] : []),
        ...(pb.group.state_code ? [{ label: 'Registrar state', value: pb.group.state_code }] : []),
    ]);

    sectionTitle(doc, 'Transactions summary');
    const s = pb.summary;
    keyValueGrid(doc, [
        { label: 'Total paid', value: inr(s.total_paid) },
        { label: 'Total dividend earned', value: inr(s.total_dividend_earned), color: GREEN },
        { label: 'Net cost', value: inr(s.net_cost) },
        {
            label: 'Prize received',
            value: s.prize.received ? inr(s.prize.amount) : 'Not Yet',
            color: s.prize.received ? GREEN : MUTED,
        },
        { label: 'Installments paid', value: `${s.installments_paid} / ${s.installments_total}` },
        { label: 'Overdue', value: String(s.overdue_count), color: s.overdue_count ? RED : INK },
    ]);

    sectionTitle(doc, 'Installments');
    table(
        doc,
        [
            { key: 'month', label: 'MONTH', width: 0.09, format: (r) => `M${r.month}` },
            { key: 'due_date', label: 'DUE DATE', width: 0.17, format: (r) => fmtDate(r.due_date) },
            { key: 'amount', label: 'AMOUNT', width: 0.15, align: 'right', format: (r) => inr(r.amount) },
            { key: 'dividend_adjusted', label: 'DIVIDEND ADJUSTED', width: 0.22, align: 'right', format: (r) => (r.dividend_adjusted ? inr(r.dividend_adjusted) : '—'), color: () => GREEN },
            { key: 'status', label: 'STATUS', width: 0.15, bold: true, color: (r) => statusColor(r.status), align: 'center' },
            { key: 'paid_on', label: 'PAID ON', width: 0.22, format: (r) => (r.paid_on ? fmtDate(r.paid_on) : '—') },
        ],
        pb.installments,
        { emptyText: 'No installments generated for this subscription.' }
    );

    sectionTitle(doc, 'Auction results');
    table(
        doc,
        [
            { key: 'month', label: 'MONTH', width: 0.09, format: (r) => `M${r.month}` },
            { key: 'winner_name', label: 'WINNER', width: 0.31, format: (r) => (r.status === 'NO_BIDS' ? 'No bids placed' : `${r.winner_name || '—'}${r.is_mine ? ' (You)' : ''}`) },
            { key: 'winning_discount_pct', label: 'DISCOUNT', width: 0.2, align: 'right', format: (r) => (r.winning_discount_pct != null ? `${r.winning_discount_pct}% (${inr(r.winning_discount_amount)})` : '—') },
            { key: 'dividend_per_head', label: 'DIVIDEND / HEAD', width: 0.2, align: 'right', format: (r) => (r.dividend_per_head != null ? inr(r.dividend_per_head) : '—') },
            { key: 'my_dividend', label: 'YOUR DIVIDEND', width: 0.2, align: 'right', format: (r) => (r.my_dividend != null ? inr(r.my_dividend) : '—') },
        ],
        pb.auctions,
        { emptyText: 'No auctions have been completed for this chit yet.', highlight: (r) => r.is_mine }
    );

    sectionTitle(doc, 'Payment receipts');
    table(
        doc,
        [
            { key: 'receipt_no', label: 'RECEIPT NO.', width: 0.26, fit: true },
            { key: 'month', label: 'MONTH', width: 0.08, format: (r) => (r.month ? `M${r.month}` : '—') },
            { key: 'paid_at', label: 'DATE', width: 0.14, format: (r) => fmtDate(r.paid_at) },
            { key: 'amount', label: 'AMOUNT', width: 0.13, align: 'right', format: (r) => inr(r.amount) },
            { key: 'reference', label: 'REFERENCE', width: 0.39, indent: 12, fit: true, format: (r) => r.reference || '—' },
        ],
        pb.receipts,
        { emptyText: 'No successful payments recorded yet.' }
    );

    footer(doc, 'Computer generated statement from Naveen Chit Fund records. Net cost = total paid minus total dividend earned.');
    doc.end();
    return done;
}

/** Single payment receipt. */
export async function renderReceiptPdf({ passbook: pb, receipt, installment }) {
    const doc = newDoc(`Receipt ${receipt.receipt_no}`);
    const done = collect(doc);

    header(doc, 'PAYMENT RECEIPT', receipt.receipt_no);

    doc.fillColor(MUTED).font('regular').fontSize(8).text('AMOUNT RECEIVED', doc.page.margins.left, doc.y, { characterSpacing: 0.5 });
    doc.fillColor(GREEN).font('bold').fontSize(26).text(inr(receipt.amount), doc.page.margins.left, doc.y + 2);
    doc.fillColor(MUTED).font('regular').fontSize(9).text(`Received on ${fmtDateTime(receipt.paid_at)}`, doc.page.margins.left, doc.y + 2);
    doc.moveDown(1);

    keyValueGrid(
        doc,
        [
            { label: 'Received from', value: pb.subscription.subscriber_name },
            { label: 'Chit group', value: pb.group.name },
            { label: 'Ticket / status', value: `#${pb.subscription.ticket_number} · ${pb.subscription.subscriber_status}` },
            { label: 'Installment', value: receipt.month ? `Month ${receipt.month} of ${pb.group.duration_months}` : '—' },
            { label: 'Due date', value: installment ? fmtDate(installment.due_date) : '—' },
            { label: 'Chit value', value: inr(pb.group.chit_amount) },
            { label: 'Receipt no.', value: receipt.receipt_no },
            { label: 'Payment reference', value: receipt.reference || '—' },
            { label: 'Status', value: 'SUCCESS', color: GREEN },
        ],
        3
    );

    if (installment && installment.dividend_adjusted > 0) {
        doc.moveDown(0.4);
        doc
            .fillColor(MUTED)
            .font('regular')
            .fontSize(8.5)
            .text(
                `Dividend of ${inr(installment.dividend_adjusted)} from this month's auction is credited to your passbook.`,
                doc.page.margins.left,
                doc.y,
                { width: pageWidth(doc) }
            );
    }

    doc.moveDown(2);
    doc.fillColor(INK).font('semibold').fontSize(9).text('Naveen Chit Fund', doc.page.margins.left, doc.y);
    if (pb.group.foreman_name) doc.fillColor(MUTED).font('regular').fontSize(8.5).text(`Foreman: ${pb.group.foreman_name}`);
    if (pb.group.pso_number) doc.fillColor(MUTED).font('regular').fontSize(8.5).text(`PSO: ${pb.group.pso_number}`);

    footer(doc, 'Computer generated receipt. No signature required.');
    doc.end();
    return done;
}
