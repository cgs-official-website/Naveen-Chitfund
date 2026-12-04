import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ---------- fonts / palette (same maroon + gold template as the passbook statement) ---------

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT_NAMES = {
    regular: 'Poppins-Regular.ttf',
    medium: 'Poppins-Medium.ttf',
    semibold: 'Poppins-SemiBold.ttf',
    bold: 'Poppins-Bold.ttf',
};
// Poppins is used when found (backend/assets/fonts or frontend/assets/fonts); otherwise Helvetica and "Rs."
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

export const inr = (n) =>
    `${RUPEE}${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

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

const newDoc = (title, layout = 'portrait') => {
    const doc = new PDFDocument({
        size: 'A4',
        layout,
        margin: 40,
        bufferPages: true,
        info: { Title: title, Author: 'Naveen Chit Fund' },
    });
    doc.registerFont('regular', FONTS.regular);
    doc.registerFont('medium', FONTS.medium);
    doc.registerFont('semibold', FONTS.semibold);
    doc.registerFont('bold', FONTS.bold);
    return doc;
};

/**
 * Generic table exports used by the Super Admin Payments module.
 * A column is: { header, value: (row) => any, type?: 'text' | 'amount' | 'date' | 'status',
 *                width?: relative width for the PDF, align?: 'left' | 'right' | 'center' }
 */

// ---------- formatting helpers ------------------------------------------------------------

const IST = 'Asia/Kolkata';

export const formatIstDateTime = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: IST,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(d);
    const g = (t) => parts.find((p) => p.type === t)?.value;
    return `${g('day')}-${g('month')}-${g('year')} ${g('hour')}:${g('minute')}`;
};

// 'YYYY-MM-DD' (or Date/ISO) -> 'DD-MM-YYYY'
export const formatIstDate = (value) => {
    if (!value) return '';
    const s = String(value);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m && s.length === 10) return `${m[3]}-${m[2]}-${m[1]}`;
    return formatIstDateTime(value).slice(0, 10);
};

// +919876543210 -> "+91 98765 43210" (the spaces stop Excel turning phone numbers into 9.19E+11)
export const formatPhone = (phone) => {
    if (!phone) return '';
    const m = /^\+?91(\d{5})(\d{5})$/.exec(String(phone).replace(/\s+/g, ''));
    return m ? `+91 ${m[1]} ${m[2]}` : String(phone);
};

export const slug = (s) =>
    String(s || '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);

// ---------- CSV -----------------------------------------------------------------------------

const csvCell = (raw, type) => {
    if (raw === null || raw === undefined || raw === '') return '';
    if (type === 'amount') {
        const n = Number(raw);
        return Number.isFinite(n) ? n.toFixed(2) : '';
    }
    let s = String(raw);
    // Spreadsheet formula injection guard (values that start with = + - @ are treated as formulas)
    if (/^[=+\-@\t\r]/.test(s) && !/^\+91 /.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** UTF-8 CSV with BOM + CRLF so Excel opens it with the columns aligned and ₹/names intact. */
export function toCsv(columns, rows) {
    const lines = [columns.map((c) => csvCell(c.header)).join(',')];
    for (const row of rows) {
        lines.push(columns.map((c) => csvCell(c.value(row), c.type)).join(','));
    }
    return `﻿${lines.join('\r\n')}\r\n`;
}

// ---------- PDF (maroon / gold template, same as the passbook statement) ------------------

const STATUS_COLORS = {
    PAID: GREEN,
    SUCCESS: GREEN,
    UNPAID: AMBER,
    CREATED: AMBER,
    OVERDUE: RED,
    FAILED: RED,
};

/**
 * @param {object} o
 * @param {string} o.title        e.g. "Payments Report"
 * @param {Array<{label,value}>} o.filters  applied filters, printed under the title
 * @param {Array<{label,value,color?}>} o.summary   headline figures (tiles)
 * @param {Array} o.columns
 * @param {Array} o.rows
 * @param {string} [o.totalsLabel]  text printed after the table, e.g. "Total collected: ₹1,50,000"
 */
export async function renderTablePdf({ title, filters = [], summary = [], columns, rows, totalsLabel, emptyText }) {
    const doc = newDoc(title, 'landscape');
    const done = collect(doc);
    const x0 = doc.page.margins.left;
    const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // header band
    doc.rect(x0, 40, W, 56).fill(MAROON);
    doc.fillColor('#FFFFFF').font('bold').fontSize(16).text('Naveen Chit Fund', x0 + 16, 50, { width: W / 2 });
    doc.fillColor('#E8C766').font('medium').fontSize(8).text('NAVEEN CHITS · GOVT REG', x0 + 16, 70, { width: W / 2, characterSpacing: 1 });
    doc.fillColor('#FFFFFF').font('semibold').fontSize(12).text(title.toUpperCase(), x0 + 16, 51, { width: W - 32, align: 'right' });
    doc.fillColor('#E8C766').font('regular').fontSize(8).text(`Generated ${fmtDateTime(new Date())}`, x0 + 16, 70, { width: W - 32, align: 'right' });
    doc.y = 108;

    // filters
    if (filters.length) {
        let fx = x0;
        const fy = doc.y;
        filters.forEach((f) => {
            doc.fillColor(MUTED).font('regular').fontSize(7.5).text(`${f.label.toUpperCase()}  `, fx, fy, { continued: true, characterSpacing: 0.3 });
            doc.fillColor(INK).font('semibold').fontSize(9).text(String(f.value));
            fx += Math.max(130, (f.label.length + String(f.value).length) * 5.4 + 24);
            if (fx > x0 + W - 120) fx = x0;
            doc.y = fy;
        });
        doc.y = fy + 16;
    }

    // summary tiles
    if (summary.length) {
        const gap = 8;
        const tw = (W - gap * (summary.length - 1)) / summary.length;
        const ty = doc.y + 2;
        summary.forEach((t, i) => {
            const tx = x0 + i * (tw + gap);
            doc.roundedRect(tx, ty, tw, 40, 4).fill('#FBF6EA');
            doc.rect(tx, ty, 3, 40).fill(GOLD);
            doc.fillColor(MUTED).font('regular').fontSize(7).text(t.label.toUpperCase(), tx + 10, ty + 6, { width: tw - 14, characterSpacing: 0.3, lineBreak: false });
            doc.fillColor(t.color || INK).font('bold').fontSize(13).text(String(t.value), tx + 10, ty + 19, { width: tw - 14, lineBreak: false });
        });
        doc.y = ty + 52;
    }

    // table
    const totalW = columns.reduce((a, c) => a + (c.width || 1), 0);
    const widths = columns.map((c) => ((c.width || 1) / totalW) * W);
    const rowH = 20;
    const bottom = () => doc.page.height - 50;

    const header = () => {
        const y = doc.y;
        doc.rect(x0, y, W, 22).fill(MAROON);
        let cx = x0;
        columns.forEach((c, i) => {
            // shrink the header text until it fits on one line (never wraps or gets cut)
            const label = c.header.toUpperCase();
            let hs = 7.5;
            doc.font('semibold');
            while (hs > 5 && doc.fontSize(hs).widthOfString(label) > widths[i] - 10) hs -= 0.25;
            doc.fillColor('#FFFFFF').fontSize(hs).text(label, cx + 5, y + 7.5, {
                width: widths[i] - 10,
                align: c.align || 'left',
                lineBreak: false,
            });
            cx += widths[i];
        });
        doc.y = y + 22;
    };

    if (!rows.length) {
        doc.fillColor(MUTED).font('regular').fontSize(10).text(emptyText || 'No records match the selected filters.', x0, doc.y + 6);
    } else {
        header();
        rows.forEach((row, idx) => {
            if (doc.y + rowH > bottom()) {
                doc.addPage();
                doc.y = 40;
                header();
            }
            const y = doc.y;
            if (idx % 2 === 1) doc.rect(x0, y, W, rowH).fill('#FBF6EA');
            let cx = x0;
            columns.forEach((c, i) => {
                let text = c.value(row);
                if (c.type === 'amount' && text !== null && text !== undefined && text !== '') text = inr(text);
                text = text === null || text === undefined || text === '' ? '—' : String(text);
                const isStatus = c.type === 'status';
                const color = isStatus ? STATUS_COLORS[String(text).toUpperCase()] || INK : INK;
                doc.fillColor(color).font(isStatus ? 'semibold' : 'regular').fontSize(8).text(text, cx + 5, y + 6, {
                    width: widths[i] - 10,
                    align: c.align || 'left',
                    lineBreak: false,
                    ellipsis: true,
                });
                cx += widths[i];
            });
            doc.moveTo(x0, y + rowH).lineTo(x0 + W, y + rowH).lineWidth(0.4).strokeColor(LINE).stroke();
            doc.y = y + rowH;
        });

        if (totalsLabel) {
            if (doc.y + 30 > bottom()) doc.addPage();
            doc.moveDown(0.6);
            doc.fillColor(MAROON).font('bold').fontSize(10).text(totalsLabel, x0, doc.y + 4, { width: W, align: 'right' });
        }
    }

    // footer on every page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        const bm = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const y = doc.page.height - 30;
        doc.fillColor(MUTED).font('regular').fontSize(7.5);
        doc.text('Computer generated report from Naveen Chit Fund records.', x0, y, { width: W - 80, lineBreak: false });
        doc.text(`Page ${i - range.start + 1} of ${range.count}`, x0, y, { width: W, align: 'right', lineBreak: false });
        doc.page.margins.bottom = bm;
    }

    doc.end();
    return done;
}
