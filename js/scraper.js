export function scrapPageData() {
    const debug = { url: location.href, hostname: location.hostname || '', detectedLoginPage: false, dashItemsCount: 0, parsedEventsCount: 0, parsedCoursesCount: 0 };
    try {
        const hostname = location.hostname || '';
        if (hostname.indexOf('sso.hycu.ac.kr') !== -1 || document.querySelector('form[action*="login"]') || document.querySelector('input[type="password"]')) {
            debug.detectedLoginPage = true;
            return { loggedIn: false, events: [], courses: [], debug };
        }
    } catch (e) { }

    const events = [];
    const courses = [];
    debug.extra2Samples = [];

    const cleanCourseId = (id) => {
        if (!id) return '';
        return String(id)
            .replace(/%27\)|%27|\)|\(|['"]/g, '')
            .trim();
    };

    const cleanPath = (raw) => {
        if (!raw) return '';
        return String(raw)
            .replace(/^\s*javascript:\s*/i, '')
            .replace(/["']\s*\)?\s*$/g, '')
            .replace(/%27\)?\s*$/gi, '')
            .trim();
    };

    const buildLmsUrl = (pathOrUrl, courseId) => {
        const path = cleanPath(pathOrUrl);
        if (!path) return '';
        if (/^https?:\/\//i.test(path)) return path;
        let full = path.startsWith('/') ? `https://lms.hycu.ac.kr${path}` : `https://lms.hycu.ac.kr/${path}`;
        const cid = cleanCourseId(courseId);
        if (cid) {
            if (!/[?&]crsCreCd=/.test(full)) {
                full += (full.indexOf('?') === -1 ? '?' : '&') + `crsCreCd=${encodeURIComponent(cid)}`;
            }
        }
        return full;
    };

    const parseCourseActions = (text, fallbackCourseId = '') => {
        const raw = String(text || '');
        const actions = { examUrl: '', quizUrl: '', assignmentUrl: '', forumUrl: '', surveyUrl: '' };
        if (!raw) return actions;

        const matches = [...raw.matchAll(/checkEnterMoveCrs\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)/gi)];
        matches.forEach((m) => {
            const cid = cleanCourseId(m[1] || fallbackCourseId);
            const path = cleanPath(m[2] || '');
            const url = buildLmsUrl(path, cid);
            if (!url) return;
            const low = path.toLowerCase();
            if (low.indexOf('/quiz/') !== -1 || low.indexOf('stuquizlist') !== -1) {
                actions.quizUrl = url;
            } else if (low.indexOf('/asmnt/') !== -1 || low.indexOf('asmnt') !== -1) {
                actions.assignmentUrl = url;
            } else if (low.indexOf('/forum/') !== -1 || low.indexOf('forumlist') !== -1) {
                actions.forumUrl = url;
            } else if (low.indexOf('/resh/') !== -1 || low.indexOf('stureshlist') !== -1 || low.indexOf('survey') !== -1) {
                actions.surveyUrl = url;
            } else if (low.indexOf('/exam/') !== -1 || low.indexOf('stuexamlist') !== -1) {
                actions.examUrl = url;
            }
        });

        const cid = cleanCourseId(fallbackCourseId);
        if (cid && !actions.examUrl) {
            actions.examUrl = `https://lms.hycu.ac.kr/exam/Form/stuExamList.do?examType=EXAM&crsCreCd=${encodeURIComponent(cid)}`;
        }
        return actions;
    };

    const extractPendingFromText = (text, labels) => {
        const source = String(text || '');
        if (!source) return { done: 0, total: 0, pending: 0 };

        for (const label of labels) {
            // e.g. "과제 2/4" or "assignment 2 / 4"
            const r1 = new RegExp(`(?:${label})[^\\d]{0,20}(\\d+)\\s*\\/\\s*(\\d+)`, 'i');
            const m1 = source.match(r1);
            if (m1) {
                const done = parseInt(m1[1], 10) || 0;
                const total = parseInt(m1[2], 10) || 0;
                return { done, total, pending: Math.max(0, total - done) };
            }

            // e.g. "2/4 과제"
            const r2 = new RegExp(`(\\d+)\\s*\\/\\s*(\\d+)[^\\n\\r]{0,20}(?:${label})`, 'i');
            const m2 = source.match(r2);
            if (m2) {
                const done = parseInt(m2[1], 10) || 0;
                const total = parseInt(m2[2], 10) || 0;
                return { done, total, pending: Math.max(0, total - done) };
            }
        }

        return { done: 0, total: 0, pending: 0 };
    };

    const extractPendingFromBoxMarkup = (text, labels) => {
        const source = String(text || '');
        if (!source) return { done: 0, total: 0, pending: 0 };

        for (const label of labels) {
            // e.g. <a class="box" data-label="퀴즈">...<span><i></i>2<small>4</small></span></a>
            const r1 = new RegExp(
                `<a[^>]*data-label=["'][^"']*${label}[^"']*["'][^>]*>[\\s\\S]*?<span[^>]*>[\\s\\S]*?(?:<\\/i>)?\\s*(\\d+)\\s*<small[^>]*>\\s*(\\d+)\\s*<\\/small>`,
                'i'
            );
            const m1 = source.match(r1);
            if (m1) {
                const done = parseInt(m1[1], 10) || 0;
                const total = parseInt(m1[2], 10) || 0;
                return { done, total, pending: Math.max(0, total - done) };
            }

            // fallback: <span>2/4</span> 형태
            const r2 = new RegExp(
                `<a[^>]*data-label=["'][^"']*${label}[^"']*["'][^>]*>[\\s\\S]*?<span[^>]*>[\\s\\S]*?(\\d+)\\s*\\/\\s*(\\d+)[\\s\\S]*?<\\/span>`,
                'i'
            );
            const m2 = source.match(r2);
            if (m2) {
                const done = parseInt(m2[1], 10) || 0;
                const total = parseInt(m2[2], 10) || 0;
                return { done, total, pending: Math.max(0, total - done) };
            }
        }

        return { done: 0, total: 0, pending: 0 };
    };

    const parsePendingSummary = (text) => {
        const src = String(text || '');
        const pickPending = (labels) => {
            const fromBox = extractPendingFromBoxMarkup(src, labels);
            if (fromBox.total > 0 || fromBox.done > 0) return fromBox;
            return extractPendingFromText(src, labels);
        };

        const assignment = pickPending(['과제', 'assignment', 'asmnt']);
        const quiz = pickPending(['퀴즈', 'quiz']);
        const forum = pickPending(['토론', 'forum']);
        const survey = pickPending(['설문', 'survey', 'resh']);

        return {
            assignmentDone: assignment.done,
            assignmentTotal: assignment.total,
            assignmentPending: assignment.pending,
            quizDone: quiz.done,
            quizTotal: quiz.total,
            quizPending: quiz.pending,
            forumDone: forum.done,
            forumTotal: forum.total,
            forumPending: forum.pending,
            surveyDone: survey.done,
            surveyTotal: survey.total,
            surveyPending: survey.pending,
            pendingTotal: assignment.pending + quiz.pending + forum.pending + survey.pending
        };
    };

    try {
        const dashItems = document.querySelectorAll('.dashboard, .stuDashboard, .dashboard-item, section.item, .item');
        debug.dashItemsCount = dashItems ? dashItems.length : 0;
        if (dashItems && dashItems.length > 0) {
            dashItems.forEach((item) => {
                if (!item.querySelector || !item.querySelector('.extra2')) return;
                try {
                    if (debug.extra2Samples && debug.extra2Samples.length < 10) {
                        const ex = item.querySelector('.extra2');
                        if (ex) {
                            const ddTexts = Array.from(ex.querySelectorAll('dd')).slice(0, 5).map(d => (d.innerText || '').trim());
                            const sample = {
                                titleAttr: ex.getAttribute ? ex.getAttribute('title') || null : null,
                                ddTexts: ddTexts,
                                snippet: (ex.innerText || '').trim().slice(0, 300),
                                outer: (ex.outerHTML || '').trim().slice(0, 800)
                            };
                            debug.extra2Samples.push(sample);
                        }
                    }
                } catch (e) { }

                const exRoot = item.querySelector('.extra2');
                let parsedAny = false;
                if (exRoot) {
                    const dls = exRoot.querySelectorAll('dl');
                    dls.forEach(dl => {
                        try {
                            const dtEl = dl.querySelector('dt');
                            const dtText = dtEl ? dtEl.innerText.trim() : '';
                            const title = dl.getAttribute('title') || dtText || '';
                            const dds = dl.querySelectorAll('dd');
                            if (!title || dds.length === 0) return;
                            let dateStr = (dds[0].innerText || '').trim();
                            let durStr = (dds[1] && dds[1].innerText) ? dds[1].innerText.trim() : '';

                            // skip placeholders
                            if (title.trim() === '-' || dateStr === '-') return;

                            const periodLike = (s) => !!(s && s.match(/\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s*(\d{1,2}:\d{2})?\s*~\s*\d{4}[.\-]\d{1,2}[.\-]\d{1,2}/));
                            if (/기타/i.test(dateStr) && periodLike(durStr)) {
                                const tmp = dateStr;
                                dateStr = durStr;
                                durStr = tmp;
                            }

                            const isAssignment = /과제|assignment/i.test(title) || /과제|기타/i.test(dateStr) || /과제|기타/i.test(durStr);
                            let parsedStart = null;
                            let parsedEnd = null;
                            let isPeriod = false;

                            let periodMatch = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s+\d{1,2}:\d{2})\s*~\s*(\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s+\d{1,2}:\d{2})/);
                            if (periodMatch) {
                                isPeriod = true;
                                parsedStart = new Date(periodMatch[1].replace(/\./g, '-'));
                                parsedEnd = new Date(periodMatch[2].replace(/\./g, '-'));
                            } else {
                                periodMatch = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*~\s*(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
                                if (periodMatch) {
                                    isPeriod = true;
                                    parsedStart = new Date(periodMatch[1].replace(/\./g, '-') + ' 00:00');
                                    parsedEnd = new Date(periodMatch[2].replace(/\./g, '-') + ' 23:59');
                                } else {
                                    let p = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*(\d{1,2}:\d{2})?/);
                                    if (p) parsedStart = new Date(p[1].replace(/\./g, '-') + ' ' + (p[2] || '00:00'));
                                    else {
                                        const p2 = dateStr.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2}:\d{2})?/);
                                        if (p2) {
                                            const hhmm = p2[4] || '00:00';
                                            const parts = hhmm.split(':').map(n => parseInt(n, 10));
                                            parsedStart = new Date(parseInt(p2[1], 10), parseInt(p2[2], 10) - 1, parseInt(p2[3], 10), parts[0] || 0, parts[1] || 0);
                                        }
                                    }
                                }
                            }

                            if (parsedStart && !isNaN(parsedStart.getTime())) {
                                if (!parsedEnd) {
                                    if (isPeriod || isAssignment) {
                                        parsedEnd = new Date(parsedStart.getTime());
                                        parsedEnd.setHours(23, 59, 0, 0);
                                    } else {
                                        const minMatch = (durStr || '').match(/(\d+)분/);
                                        const min = minMatch ? parseInt(minMatch[1]) : 60;
                                        parsedEnd = new Date(parsedStart.getTime() + min * 60000);
                                    }
                                }

                                let subj = title || '';
                                let examTypeForBadge = title;
                                const titleEl = item.querySelector('.title, .subject, h3, h4, .header');
                                if (titleEl) {
                                    const courseName = (titleEl.innerText || '').trim();
                                    if (isAssignment) {
                                        const examTypeText = dtText.toLowerCase();
                                        if (examTypeText.indexOf('중간') !== -1 || examTypeText.indexOf('mid') !== -1) {
                                            subj = courseName + ' - 중간과제';
                                            examTypeForBadge = '중간과제';
                                        } else if (examTypeText.indexOf('기말') !== -1 || examTypeText.indexOf('final') !== -1) {
                                            subj = courseName + ' - 기말과제';
                                            examTypeForBadge = '기말과제';
                                        } else {
                                            subj = courseName + ' - 과제';
                                            examTypeForBadge = '과제';
                                        }
                                    } else {
                                        subj = `${courseName} - ${title}`;
                                    }
                                }

                                let teacherInfo = '';
                                try {
                                    const extra1El = item.querySelector('.extra1');
                                    if (extra1El) {
                                        const text = (extra1El.innerText || '').trim();
                                        teacherInfo = text.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
                                    }
                                } catch (e) { }

                                events.push({
                                    subject: subj,
                                    desc: '',
                                    extra1: teacherInfo,
                                    duration: durStr || '60분',
                                    start: parsedStart.getTime(),
                                    end: parsedEnd.getTime(),
                                    examType: examTypeForBadge,
                                    isAssignment: isAssignment,
                                    isPeriod: isPeriod
                                });
                                parsedAny = true;
                            }
                        } catch (e) { }
                    });
                }

                if (!parsedAny) {
                    const text = item.innerText || '';
                    let m = text.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*(\d{1,2}:\d{2})?/);
                    let datePart = null;
                    let timePart = null;
                    if (m) {
                        datePart = m[1].replace(/\./g, '-');
                        timePart = m[2] || '00:00';
                    } else {
                        const m2 = text.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2}:\d{2})?/);
                        if (m2) {
                            datePart = `${m2[1]}-${('0' + m2[2]).slice(-2)}-${('0' + m2[3]).slice(-2)}`;
                            timePart = m2[4] || '00:00';
                        }
                    }
                    if (datePart) {
                        const dt = new Date(datePart + ' ' + timePart);
                        if (!isNaN(dt.getTime())) {
                            const start = dt.getTime();
                            const end = dt.getTime() + (60 * 60000);
                            let subj = '';
                            const titleEl = item.querySelector('.title, .subject, h3, h4, .header');
                            if (titleEl) subj = (titleEl.innerText || '').trim();
                            if (!subj) subj = text.split('\n')[0].trim().slice(0, 80);

                            const itemText = (item && item.innerText) ? item.innerText : (titleEl ? titleEl.innerText : '');
                            const isAssignmentFallback = /과제|assignment/i.test(itemText) || /기타/i.test('');
                            let examTypeForBadgeFallback = '시험';
                            const lower = (itemText || '').toLowerCase();
                            if (isAssignmentFallback) {
                                if (/중간|mid/i.test(lower)) examTypeForBadgeFallback = '중간과제';
                                else if (/기말|final/i.test(lower)) examTypeForBadgeFallback = '기말과제';
                                else examTypeForBadgeFallback = '과제';
                            } else {
                                if (/중간|mid/i.test(lower)) examTypeForBadgeFallback = '중간고사';
                                else if (/기말|final/i.test(lower)) examTypeForBadgeFallback = '기말고사';
                                else examTypeForBadgeFallback = '시험';
                            }

                            if (isAssignmentFallback) {
                                if (examTypeForBadgeFallback === '중간과제') subj = subj + ' - 중간과제';
                                else if (examTypeForBadgeFallback === '기말과제') subj = subj + ' - 기말과제';
                                else subj = subj + ' - 과제';
                            }

                            events.push({ subject: subj, desc: '', duration: '60분', start, end, examType: examTypeForBadgeFallback, isAssignment: isAssignmentFallback, isPeriod: false });
                        }
                    }
                }

                const link = item.querySelector('a');
                if (link) {
                    const name = (link.innerText || link.title || link.getAttribute('href') || '').trim();
                    const href = link.getAttribute('href') || '';
                    const idMatch = href.match(/crsCreCd=([^&]+)/) || href.match(/(\d{4}[A-Za-z0-9]+)/);
                    const id = cleanCourseId(idMatch ? idMatch[1] : '');
                    const actionSources = [
                        href,
                        link.getAttribute('onclick') || '',
                        item.getAttribute('onclick') || '',
                        item.innerHTML || '',
                        item.innerText || ''
                    ].join('\n');
                    const actions = parseCourseActions(actionSources, id);
                    const pending = parsePendingSummary(actionSources);
                    if (name && id) courses.push({ name, id, href, ...actions, ...pending });
                }
            });
        }
    } catch (e) { }

    try {
        const items = document.querySelectorAll('section.item');
        if (items && items.length > 0 && events.length === 0) {
            items.forEach((item) => {
                const headerEl = item.querySelector('.header .h4');
                if (!headerEl) return;
                const rawName = headerEl.innerText.replace(/[\n\t]/g, '').replace(/\s+/g, ' ').trim();
                const linkAttr = headerEl.getAttribute('href') || headerEl.getAttribute('onclick') || "";
                let courseId = "";
                const idMatch = linkAttr.match(/['"](\d{4}[A-Za-z0-9]+)['"]/);
                if (idMatch) courseId = idMatch[1];
                if (courseId) {
                    const actionSources = [
                        linkAttr,
                        headerEl.getAttribute('onclick') || '',
                        item.getAttribute('onclick') || '',
                        item.innerHTML || '',
                        item.innerText || ''
                    ].join('\n');
                    const actions = parseCourseActions(actionSources, courseId);
                    const pending = parsePendingSummary(actionSources);
                    courses.push({ name: rawName, id: cleanCourseId(courseId), ...actions, ...pending });
                }

                item.querySelectorAll('.extra2 dl').forEach((node) => {
                    const dtEl = node.querySelector('dt');
                    const dtText = dtEl ? dtEl.innerText.trim() : '';
                    const title = node.getAttribute('title') || dtText || '';
                    const dds = node.querySelectorAll('dd');
                    if (title && dds.length >= 2) {
                        const dateStr = dds[0].innerText.trim();
                        const durStr = dds[1].innerText.trim();

                        if (title.trim() === '-' || dateStr === '-') {
                            return;
                        }

                        const isAssignment = title.toLowerCase().indexOf('과제') !== -1 || title.toLowerCase().indexOf('assignment') !== -1 || durStr.toLowerCase().indexOf('기타') !== -1;

                        let parsedStart = null;
                        let parsedEnd = null;
                        let isPeriod = false;

                        let periodMatch = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s+\d{1,2}:\d{2})\s*~\s*(\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\s+\d{1,2}:\d{2})/);
                        if (periodMatch) {
                            isPeriod = true;
                            parsedStart = new Date(periodMatch[1].replace(/\./g, '-'));
                            parsedEnd = new Date(periodMatch[2].replace(/\./g, '-'));
                        } else {
                            periodMatch = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*~\s*(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
                            if (periodMatch) {
                                isPeriod = true;
                                parsedStart = new Date(periodMatch[1].replace(/\./g, '-') + ' 00:00');
                                parsedEnd = new Date(periodMatch[2].replace(/\./g, '-') + ' 23:59');
                            } else {
                                const p1 = dateStr.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})\s*(\d{1,2}:\d{2})?/);
                                if (p1) {
                                    parsedStart = new Date(p1[1].replace(/\./g, '-') + ' ' + (p1[2] || '00:00'));
                                } else {
                                    const p2 = dateStr.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2}:\d{2})?/);
                                    if (p2) {
                                        const hhmm = p2[4] || '00:00';
                                        const parts = hhmm.split(':').map(n => parseInt(n, 10));
                                        parsedStart = new Date(parseInt(p2[1], 10), parseInt(p2[2], 10) - 1, parseInt(p2[3], 10), parts[0] || 0, parts[1] || 0);
                                    }
                                }
                            }
                        }

                        if (parsedStart && !isNaN(parsedStart.getTime())) {
                            if (!parsedEnd) {
                                if (isPeriod || isAssignment) {
                                    parsedEnd = new Date(parsedStart.getTime());
                                    parsedEnd.setHours(23, 59, 0, 0);
                                } else {
                                    const minMatch = durStr.match(/(\d+)분/);
                                    const min = minMatch ? parseInt(minMatch[1]) : 60;
                                    parsedEnd = new Date(parsedStart.getTime() + min * 60000);
                                }
                            }

                            let examTypeForBadge = title;
                            let subj = rawName + ' - ' + title;

                            if (isAssignment) {
                                const examTypeText = dtText.toLowerCase();
                                if (examTypeText.indexOf('중간') !== -1 || examTypeText.indexOf('mid') !== -1) {
                                    subj = rawName + ' - 중간과제';
                                    examTypeForBadge = '중간과제';
                                } else if (examTypeText.indexOf('기말') !== -1 || examTypeText.indexOf('final') !== -1) {
                                    subj = rawName + ' - 기말과제';
                                    examTypeForBadge = '기말과제';
                                } else {
                                    subj = rawName + ' - 과제';
                                    examTypeForBadge = '과제';
                                }
                            }

                            let teacherInfo = '';
                            try {
                                const extra1El = item.querySelector('.extra1');
                                if (extra1El) {
                                    const text = (extra1El.innerText || '').trim();
                                    teacherInfo = text.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
                                }
                            } catch (e) { }

                            events.push({
                                subject: subj,
                                desc: `${durStr}`,
                                extra1: teacherInfo,
                                duration: durStr,
                                start: parsedStart.getTime(),
                                end: parsedEnd.getTime(),
                                examType: examTypeForBadge,
                                isAssignment: isAssignment,
                                isPeriod: isPeriod
                            });
                        }
                    }
                });
                try {
                    const exRoot = item.querySelector('.extra2');
                    if (exRoot && debug.extra2Samples && debug.extra2Samples.length < 10) {
                        const ddTexts = Array.from(exRoot.querySelectorAll('dd')).slice(0, 5).map(d => (d.innerText || '').trim());
                        debug.extra2Samples.push({ titleAttr: exRoot.getAttribute('title') || null, ddTexts, snippet: (exRoot.innerText || '').trim().slice(0, 300), outer: (exRoot.outerHTML || '').trim().slice(0, 800) });
                    }
                } catch (e) { }
            });
        }
    } catch (e) { }

    debug.parsedEventsCount = events.length;
    debug.parsedCoursesCount = courses.length;
    return { loggedIn: true, events: events, courses: courses, debug };
}
