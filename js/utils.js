// Utility helpers (truncate, HSL->HEX, date parsing)
export function truncateText(text, maxLen = 60) {
    if (!text) return '';
    try {
        // strip HTML tags
        let s = String(text).replace(/<[^>]*>/g, '');
        // normalize whitespace
        s = s.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (s.length <= maxLen) return s;
        const cut = s.lastIndexOf(' ', maxLen);
        if (cut > Math.floor(maxLen * 0.6)) return s.slice(0, cut) + '…';
        return s.slice(0, maxLen - 1) + '…';
    } catch (e) { return String(text).slice(0, maxLen); }
}

export function hslToHex(hsl) {
    try {
        const m = hsl.match(/hsl\s*\(\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\s*\)/i);
        if (!m) return null;
        const h = parseFloat(m[1]) / 360;
        const s = parseFloat(m[2]) / 100;
        const l = parseFloat(m[3]) / 100;
        function hue2rgb(p, q, t) {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        }
        let r, g, b;
        if (s === 0) { r = g = b = l; } else {
            const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            const p = 2 * l - q;
            r = hue2rgb(p, q, h + 1 / 3);
            g = hue2rgb(p, q, h);
            b = hue2rgb(p, q, h - 1 / 3);
        }
        const toHex = x => ('0' + Math.round(x * 255).toString(16)).slice(-2);
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    } catch (e) { return null; }
}

export function parseDateFromString(text, yearHint, monthHint) {
    if (!text) return null;
    try {
        // yyyy.mm.dd hh:MM or yyyy-mm-dd hh:MM
        let m = text.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*(\d{1,2}:\d{2})/);
        if (!m) m = text.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
        if (m) {
            const datePart = m[1].replace(/\./g, '-');
            const timePart = (m[2] || '00:00').trim();
            const dt = new Date(datePart + ' ' + timePart);
            if (!isNaN(dt.getTime())) return dt.getTime();
        }

        // Korean style: 2025년 12월 10일 09:00
        m = text.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2}:\d{2})?/);
        if (m) {
            const y = parseInt(m[1], 10); const mo = parseInt(m[2], 10) - 1; const d = parseInt(m[3], 10);
            const t = m[4] || '00:00';
            const dt = new Date(y, mo, d, ...t.split(':').map(n => parseInt(n, 10)));
            if (!isNaN(dt.getTime())) return dt.getTime();
        }

        // match mm.dd or mm-dd (assume yearHint)
        m = text.match(/(\d{1,2}[.\-]\d{1,2})\s*(\d{1,2}:\d{2})?/);
        if (m && typeof yearHint === 'number') {
            const parts = m[1].split(/[.\-]/).map(x => parseInt(x, 10));
            const mo = parts[0] - 1; const d = parts[1];
            const t = m[2] || '00:00';
            const dt = new Date(yearHint, mo, d, ...t.split(':').map(n => parseInt(n, 10)));
            if (!isNaN(dt.getTime())) return dt.getTime();
        }
    } catch (e) { }
    return null;
}

export function escapeHtml(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function cleanCourseId(id) {
    return String(id || '').replace(/%27\)|%27|\)|\(|['"]/g, '').trim();
}

export function cleanPath(p) {
    return String(p || '')
        .replace(/^\s*javascript:\s*/i, '')
        .replace(/["']\s*\)?\s*$/g, '')
        .replace(/%27\)?\s*$/gi, '')
        .trim();
}

export function toAbsLmsUrl(urlOrPath) {
    const p = cleanPath(urlOrPath);
    if (!p) return '';
    if (/^https?:\/\//i.test(p)) return p;
    return p.startsWith('/') ? `https://lms.hycu.ac.kr${p}` : `https://lms.hycu.ac.kr/${p}`;
}

export function resolveActionUrl(course, type) {
    const id = cleanCourseId(course.id || '');
    if (type === 'exam') {
        if (course.examUrl) return toAbsLmsUrl(course.examUrl);
        return `https://lms.hycu.ac.kr/exam/Form/stuExamList.do?examType=EXAM&crsCreCd=${encodeURIComponent(id)}`;
    }
    if (type === 'quiz') return toAbsLmsUrl(course.quizUrl || '');
    if (type === 'assignment') return toAbsLmsUrl(course.assignmentUrl || '');
    if (type === 'forum') return toAbsLmsUrl(course.forumUrl || '');
    if (type === 'survey') return toAbsLmsUrl(course.surveyUrl || '');
    return '';
}
