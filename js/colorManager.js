import { hslToHex } from './utils.js';

export function loadCourseColorMap() {
    try {
        const raw = localStorage.getItem('hycu_course_colors');
        return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
}
export function saveCourseColorMap(map) {
    try { localStorage.setItem('hycu_course_colors', JSON.stringify(map)); } catch (e) { }
}
export function getOrAssignCourseColor(courseName) {
    const palette = ['#2563eb', '#7c3aed', '#ef4444', '#059669', '#f59e0b', '#db2777', '#0ea5e9', '#f97316', '#10b981', '#ef3b2d'];
    const map = loadCourseColorMap();
    const key = String(courseName || '').trim();
    if (!key) return '#9ca3af';
    if (map[key]) return map[key];
    const used = new Set(Object.values(map));
    let chosen = palette.find(c => !used.has(c));
    if (!chosen) {
        const hue = (Object.keys(map).length * 47) % 360;
        chosen = `hsl(${hue} 72% 50%)`;
    }
    map[key] = chosen;
    saveCourseColorMap(map);
    return chosen;
}
