// 뒤로가기 버튼들
document.querySelectorAll('.back-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        switchView('view-main');
    });
});

// 시험 일정 캘린더 클릭
document.getElementById('goCalendar').addEventListener('click', () => {
    switchView('view-loading'); // 로딩 화면 표시
    // 약간의 딜레이를 줘서 로딩바가 보이게 함 (UX)
    setTimeout(() => executeScriptInTab('calendar'), 300);
});

// 시험 점수 확인 클릭
const goExamScoreBtn = document.getElementById('goExamScore');
if (goExamScoreBtn) {
    goExamScoreBtn.addEventListener('click', () => {
        switchView('view-loading'); // 로딩 화면 표시
        setTimeout(() => executeScriptInTab('score'), 300);
    });
}

// 과목별 활동(과제/퀴즈/토론/설문) 클릭
const goCourseActivitiesBtn = document.getElementById('goCourseActivities');
if (goCourseActivitiesBtn) {
    goCourseActivitiesBtn.addEventListener('click', () => {
        switchView('view-loading'); // 로딩 화면 표시
        setTimeout(() => executeScriptInTab('activities'), 300);
    });
}

// HYCU 강의실 이동 클릭
document.getElementById('goHycu').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://lms.hycu.ac.kr/dashboard/stuDashboard.do' });
});

// ICS 다운로드 버튼 (데이터는 전역 변수에 저장됨)
let globalEvents = [];
let qrGenerated = false;
document.getElementById('downloadIcs').addEventListener('click', async () => {
    if (!globalEvents || globalEvents.length === 0) {
        alert('다운로드할 일정이 없습니다.');
        return;
    }
    const btn = document.getElementById('downloadIcs');
    try {
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg> <span>저장 중...</span>';
        }
        await downloadICS(globalEvents);
    } catch (e) {
        const msg = e && e.message ? e.message : '다운로드에 실패했습니다.';
        alert(msg);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg> <span>캘린더 파일 저장</span>';
        }
    }
});

// QR button listener removed

const DASHBOARD_PATTERN = '*://lms.hycu.ac.kr/dashboard/stuDashboard.do*';

function getPendingTotalFromCourses(courses) {
    return (courses || []).reduce((sum, c) => {
        const n = Number(c && c.pendingTotal ? c.pendingTotal : 0);
        return sum + (isNaN(n) ? 0 : n);
    }, 0);
}

function setActivitiesPendingBadgeCount(pendingTotal) {
    const badge = document.getElementById('activitiesPendingBadge');
    if (!badge) return 0;
    const value = Number(pendingTotal) || 0;
    if (value > 0) {
        badge.style.display = 'inline-flex';
        badge.innerText = `${value}`;
    } else {
        badge.style.display = 'none';
        badge.innerText = '0';
    }
    return value;
}

function updateActivitiesPendingBadge(courses) {
    const pendingTotal = getPendingTotalFromCourses(courses);
    return setActivitiesPendingBadgeCount(pendingTotal);
}

function notifyPendingDaily(pendingTotal) {
    if (!chrome || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['hycuLastPendingNotifyDate'], (res) => {
        const today = new Date().toISOString().slice(0, 10);
        const lastNotifyDate = res && res.hycuLastPendingNotifyDate ? String(res.hycuLastPendingNotifyDate) : '';
        if (pendingTotal <= 0) return;
        if (lastNotifyDate === today) return;
        if (!chrome.notifications || !chrome.notifications.create) return;

        chrome.notifications.create('', {
            type: 'basic',
            iconUrl: 'icon.png',
            title: 'HYCU 도우미 알림',
            message: `과목별 과제/퀴즈/토론/설문 미완료 ${pendingTotal}개가 있습니다.`
        });

        chrome.storage.local.set({ hycuLastPendingNotifyDate: today });
    });
}

function refreshPendingFromDashboardIfAvailable() {
    if (!chrome || !chrome.tabs || !chrome.scripting) return;

    chrome.tabs.query({ url: DASHBOARD_PATTERN }, (tabsFound) => {
        if (!tabsFound || tabsFound.length === 0 || !tabsFound[0].id) return;
        const tabId = tabsFound[0].id;

        const runScrape = () => {
            chrome.scripting.executeScript({ target: { tabId }, function: scrapPageData }, (results) => {
                if (chrome.runtime.lastError || !results || !results[0] || !results[0].result) return;
                const data = results[0].result;
                if (!data || data.loggedIn === false) return;

                const pendingTotal = updateActivitiesPendingBadge(data.courses || []);
                chrome.storage.local.set({ hycuLastPendingTotal: pendingTotal });
                notifyPendingDaily(pendingTotal);
            });
        };

        chrome.tabs.get(tabId, (tab) => {
            if (tab && tab.status === 'complete') {
                runScrape();
                return;
            }
            const onUpdated = (updatedId, changeInfo) => {
                if (updatedId !== tabId) return;
                if (changeInfo.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(onUpdated);
                    runScrape();
                }
            };
            chrome.tabs.onUpdated.addListener(onUpdated);
        });
    });
}

function initPendingOnPopupOpen() {
    if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(['hycuLastPendingTotal'], (res) => {
            const cached = Number(res && res.hycuLastPendingTotal ? res.hycuLastPendingTotal : 0);
            setActivitiesPendingBadgeCount(cached);
        });
    }
    refreshPendingFromDashboardIfAvailable();
}

initPendingOnPopupOpen();

// --- 로딩 상태 관리 ---
let lastMode = null;
let loadingTimer = null;
const LOADING_TIMEOUT_MS = 5000; // 5초

function clearLoadingTimer() {
    if (loadingTimer) {
        clearTimeout(loadingTimer);
        loadingTimer = null;
    }
}

function showLoadingUI() {
    // 기본 로딩 뷰와 스피너 표시, 실패 UI 숨김
    switchView('view-loading');
    const loadingText = document.querySelector('#view-loading .loading-text');
    if (loadingText) loadingText.innerText = '강의실 정보를 읽고 있습니다...';
    const spinner = document.getElementById('loading-spinner');
    if (spinner) spinner.style.display = 'inline-block';
    const fail = document.getElementById('load-fail');
    if (fail) fail.style.display = 'none';

    clearLoadingTimer();
    loadingTimer = setTimeout(() => {
        // 메시지를 빈 문자열로 전달하면 로딩 텍스트는 숨겨집니다(요청에 따라)
        showLoadFailed('');
    }, LOADING_TIMEOUT_MS);
}

function showLoadFailed(message) {
    clearLoadingTimer();
    const spinner = document.getElementById('loading-spinner');
    if (spinner) spinner.style.display = 'none';
    const loadingText = document.querySelector('#view-loading .loading-text');
    if (loadingText) {
        if (message) {
            loadingText.style.display = 'block';
            loadingText.innerText = message;
        } else {
            // 빈 메시지일 경우 텍스트 숨기기
            loadingText.style.display = 'none';
        }
    }
    const fail = document.getElementById('load-fail');
    if (fail) fail.style.display = 'block';
    // Note: login button was removed — the popup will only show a login-needed message.
}

// 짧게 표시할 텍스트를 자르는 유틸 (HTML 태그 제거, 공백 정리)
// import small helpers from module to keep this file concise
import { truncateText, hslToHex, parseDateFromString, escapeHtml, resolveActionUrl } from './js/utils.js';
import { loadCourseColorMap, saveCourseColorMap, getOrAssignCourseColor } from './js/colorManager.js';
import { scrapPageData } from './js/scraper.js';

// 범용 카드형 이벤트 행 생성기
// options.compact: true면 패딩/폰트/배지 크기를 줄여서 Day-list 용으로 사용
function createCardEventRow(ev, { compact = false } = {}) {
    const row = document.createElement('div');
    row.className = 'event-card-row';
    if (compact) row.style.marginBottom = '8px';

    // 1) Color swatch (left)
    const swatchWrap = document.createElement('div');
    swatchWrap.className = 'event-card-swatch';
    
    let subjectOnly = (ev.subject || '(무제)').split(' - ')[0];
    subjectOnly = subjectOnly
        .replace(/\s*교수[\s\n]+[^\n]+/gi, '')
        .replace(/\s*조교[\s\n]+[^\n]+/gi, '')
        .replace(/\([^)]*\d{2,3}[-\s]?\d{3,4}[-\s]?\d{4}[^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
        
    const swatch = document.createElement('div');
    swatch.style.width = '10px';
    swatch.style.height = '10px';
    swatch.style.borderRadius = '50%';
    swatch.style.backgroundColor = getOrAssignCourseColor(subjectOnly);
    swatchWrap.appendChild(swatch);

    // 2) Content (middle)
    const content = document.createElement('div');
    content.className = 'event-card-content';
    
    const title = document.createElement('div');
    title.className = 'event-card-title';
    title.innerText = subjectOnly;
    
    const sub = document.createElement('div');
    sub.className = 'event-card-sub';
    
    let timeInfo = '';
    try {
        const d = new Date(ev.start);
        if (!isNaN(d.getTime())) {
            const timeStr = `${('0' + d.getHours()).slice(-2)}:${('0' + d.getMinutes()).slice(-2)}`;
            if (ev.isPeriod || ev.isAssignment) {
                const endDate = new Date(ev.end);
                const endStr = !isNaN(endDate.getTime()) ? `${('0' + (endDate.getMonth()+1)).slice(-2)}/${('0' + endDate.getDate()).slice(-2)}` : '';
                timeInfo = `${('0' + (d.getMonth()+1)).slice(-2)}/${('0' + d.getDate()).slice(-2)} ~ ${endStr}`;
            } else {
                timeInfo = timeStr;
                if (ev.duration) {
                    let durStr = ev.duration.replace(/시험시간:\s*/gi, '').trim();
                    let durationMins = 0;
                    const matchMin = durStr.match(/(\d+)분/);
                    if (matchMin) durationMins += parseInt(matchMin[1], 10);
                    const matchHour = durStr.match(/(\d+)시간/);
                    if (matchHour) durationMins += parseInt(matchHour[1], 10) * 60;
                    
                    if (durationMins > 0) {
                        const endD = new Date(d.getTime() + durationMins * 60000);
                        const endTimeStr = `${('0' + endD.getHours()).slice(-2)}:${('0' + endD.getMinutes()).slice(-2)}`;
                        timeInfo += ` ~ ${endTimeStr}`;
                    } else if (durStr) {
                        timeInfo += ` (${durStr})`;
                    }
                }
            }
        } else {
            timeInfo = ev.timeText || '';
        }
    } catch(e) {}

    let infoText = ev.extra1 || ev.desc || ev.meta || '';
    infoText = truncateText(infoText, compact ? 40 : 60);
    infoText = escapeHtml(infoText);
    infoText = infoText.replace(/\s+조교\s+/g, '<br>조교 ');
    infoText = infoText.replace(/\s*·\s*/g, '<br>');
    
    let htmlLines = [];
    if (timeInfo) htmlLines.push(timeInfo);
    if (infoText) htmlLines.push(infoText);
    
    content.appendChild(title);
    if (htmlLines.length > 0) {
        sub.innerHTML = htmlLines.join('<br>');
        content.appendChild(sub);
    }

    // 3) Badge (right)
    const badgeWrap = document.createElement('div');
    badgeWrap.className = 'event-card-badge-wrap';
    
    const badge = document.createElement('div');
    badge.className = 'event-card-pill';
    
    const et = (ev.examType || '').toLowerCase();
    const isAssignment = ev.isAssignment || et.indexOf('과제') !== -1 || et.indexOf('assignment') !== -1;
    let badgeText = ev.examType || '시험';

    if (isAssignment) {
        if (et.indexOf('기말') !== -1 || et.indexOf('final') !== -1) {
            badgeText = '기말과제';
            badge.style.background = '#e8f3ff';
            badge.style.color = '#1b64da';
        } else if (et.indexOf('중간') !== -1 || et.indexOf('mid') !== -1) {
            badgeText = '중간과제';
            badge.style.background = '#e8f3ff';
            badge.style.color = '#1b64da';
        } else {
            badgeText = '과제';
            badge.style.background = '#f2f3f5';
            badge.style.color = '#4e5968';
        }
    } else {
        if (et.indexOf('기말') !== -1 || et.indexOf('final') !== -1) {
            badgeText = '기말고사';
            badge.style.background = '#feeef0';
            badge.style.color = '#e32940';
        } else if (et.indexOf('중간') !== -1 || et.indexOf('mid') !== -1) {
            badgeText = '중간고사';
            badge.style.background = '#fff4e6';
            badge.style.color = '#e67700';
        } else {
            badgeText = '시험';
            badge.style.background = '#f2f3f5';
            badge.style.color = '#4e5968';
        }
    }
    badge.innerText = badgeText;
    
    badgeWrap.appendChild(badge);

    row.appendChild(swatchWrap);
    row.appendChild(content);
    row.appendChild(badgeWrap);
    return row;
}


// --- 2. 공통 함수들 ---

function switchView(viewId) {
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(viewId);
    if (target) target.classList.add('active');
    // show/hide top back button: visible on any view except main
    const topBack = document.getElementById('topBackBtn');
    const topHome = document.getElementById('topHomeBtn');
    if (topBack && topHome) {
        if (viewId === 'view-main' || viewId === 'view-loading') {
            topBack.style.display = 'none';
            topHome.style.display = 'none';
        } else {
            topBack.style.display = 'block';
            topHome.style.display = 'block';
        }
    }
}

function executeScriptInTab(mode) {
    // mode 저장 및 로딩 UI 표시 (타이머 시작)
    lastMode = mode;
    showLoadingUI();

    const dashboardPattern = '*://lms.hycu.ac.kr/dashboard/stuDashboard.do*';
    const dashboardUrl = 'https://lms.hycu.ac.kr/dashboard/stuDashboard.do';

    // try to find an existing dashboard tab first
    chrome.tabs.query({ url: dashboardPattern }, (tabsFound) => {
        const useOrCreate = (tabId, isTemp) => {
            // ensure we execute when tab is fully loaded
            const onUpdated = (updatedId, changeInfo) => {
                if (updatedId !== tabId) return;
                if (changeInfo.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(onUpdated);
                    // Before executing script, check the tab's final URL to detect redirects
                    chrome.tabs.get(tabId, (tabInfo) => {
                        try {
                            const finalUrl = (tabInfo && tabInfo.url) ? tabInfo.url : '';
                            const isDashboard = finalUrl.indexOf('lms.hycu.ac.kr/dashboard/stuDashboard.do') !== -1;
                            const isLms = finalUrl.indexOf('lms.hycu.ac.kr') !== -1;
                            const isSso = finalUrl.indexOf('sso.hycu.ac.kr') !== -1;
                            const isRoad = finalUrl.indexOf('road.hycu.ac.kr') !== -1;

                            // If the final URL is not on the LMS domain at all, treat as redirect/login required
                            if (!isLms) {
                                console.warn('Dashboard tab loaded a non-LMS URL (redirect):', finalUrl);
                                clearLoadingTimer();
                                if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }

                                // Don't open SSO automatically. Prompt the user to login manually.
                                showLoadFailed('로그인이 필요합니다. 브라우저에서 SSO에 로그인한 뒤 재시도하세요.');
                                const fail = document.getElementById('load-fail'); if (fail) fail.dataset.loginRequired = 'true';
                                return;
                            }

                            // Proceed to execute script on the dashboard page
                            console.log('[hycu] Preparing to execute in tab', tabId, 'finalUrl=', finalUrl, 'mode=', mode);

                            // (학기 관련 모드 'fetchTerms' / 'fetchAllTerms' 은 팝업에서 제거됨)

                            // If a specific term was selected in the popup and we're about to fetch calendar,
                            // first set the term on the page and allow it to update, then run scrapPageData.
                            const runScrap = () => {
                                chrome.scripting.executeScript({ target: { tabId }, function: scrapPageData }, (results) => {
                                    clearLoadingTimer();
                                    if (chrome.runtime.lastError || !results || !results[0] || !results[0].result) {
                                        console.error('[hycu] scripting.executeScript failed or returned no result', chrome.runtime.lastError, results);
                                        showLoadFailed('페이지에서 데이터를 읽을 수 없습니다.\n확인 후 다시 시도하세요.');
                                        if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }
                                        return;
                                    }
                                    const data = results[0].result;
                                    // log debug info returned from the page context (if any)
                                    try {
                                        if (data && data.debug) console.log('[hycu] scrapPageData debug:', data.debug);
                                    } catch (e) { console.warn('[hycu] failed to log scrap debug', e); }
                                    if (data && data.loggedIn === false) {
                                        // not logged in -> prompt login
                                        alert("강의실 홈에서 다시 시도해주세요");
                                        chrome.tabs.update(tabId, { active: true });
                                        showLoadFailed('로그인이 필요합니다. HYCU에서 로그인한 뒤 재시도하세요.');
                                        if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }
                                        const fail = document.getElementById('load-fail'); if (fail) fail.dataset.loginRequired = 'true';
                                        return;
                                    }

                                    if (data && data.events && data.events.length === 0 && data.courses && data.courses.length === 0) {
                                        alert("강의실 홈에서 다시 시도해주세요");
                                        chrome.tabs.update(tabId, { active: true });
                                        showLoadFailed('페이지에서 강의 정보를 찾지 못했습니다.\n로그인 상태나 페이지를 확인해주세요.');
                                        if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }
                                        return;
                                    }

                                    // 정상 처리
                                    const pendingTotal = updateActivitiesPendingBadge(data.courses || []);
                                    if (chrome && chrome.storage && chrome.storage.local) {
                                        chrome.storage.local.set({ hycuLastPendingTotal: pendingTotal });
                                    }
                                    notifyPendingDaily(pendingTotal);

                                    if (mode === 'calendar') {
                                        renderCalendar(data.events);
                                        switchView('view-calendar');
                                        if (!qrGenerated) {
                                            qrGenerated = true;
                                            uploadIcsAndRenderQr(data.events);
                                        }
                                    } else if (mode === 'score') {
                                        renderExamScores(data.courses);
                                        switchView('view-score');
                                    } else if (mode === 'activities') {
                                        renderCourseActivities(data.courses);
                                        switchView('view-activities');
                                    }
                                    // close the temporary dashboard tab to keep popup focused
                                    if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }
                                });
                            };

                            // always run scrap directly (term forcing removed)
                            runScrap();
                        } catch (err) {
                            console.error('Error while checking tab URL or executing script:', err);
                            clearLoadingTimer();
                            showLoadFailed('예기치 않은 오류가 발생했습니다.');
                            if (isTemp) { try { chrome.tabs.remove(tabId); } catch (e) { } }
                        }
                    });
                }
            };
            chrome.tabs.onUpdated.addListener(onUpdated);
            // in case tab already loaded
            chrome.tabs.get(tabId, (tab) => {
                if (tab && tab.status === 'complete') {
                    // trigger manually
                    onUpdated(tabId, { status: 'complete' });
                }
            });
        };

        if (tabsFound && tabsFound.length > 0) {
            useOrCreate(tabsFound[0].id, false);
        } else {
            // 기존 LMS 대시보드 탭이 없으면 alert 후 새 탭 열기
            alert("강의실 홈에서 다시 시도해주세요");
            chrome.tabs.create({ url: dashboardUrl, active: true }, (tab) => {
                if (!tab || !tab.id) {
                    clearLoadingTimer();
                    showLoadFailed('대시보드 탭을 열 수 없습니다. 다시 시도해주세요.');
                    return;
                }
                useOrCreate(tab.id, false); // 탭 유지
            });
        }
    });
}

// 화면 그리기: 캘린더 (리스트/달력 모드 지원, 과목 토글, 정렬)
let calendarViewMode = 'list'; // 'list' or 'calendar'
let sortBy = 'date'; // 'date' or 'course'
let sortOrder = 'asc'; // 'asc' or 'desc'
const courseExpanded = {}; // courseName -> bool
let calendarYear = null;
let calendarMonth = null; // 0-based

function renderCalendar(events) {
    globalEvents = events;
    // ensure controls exist
    const sortSelect = document.getElementById('sortBy');
    const sortOrderBtn = document.getElementById('sortOrderBtn');
    const sortControls = document.getElementById('sortControls');
    const btnViewList = document.getElementById('btnViewList');
    const btnViewCalendar = document.getElementById('btnViewCalendar');

    if (sortSelect) sortSelect.value = sortBy;
    if (sortOrderBtn) sortOrderBtn.innerText = sortOrder === 'asc' ? '오름차순' : '내림차순';
    if (btnViewList && btnViewCalendar) {
        if (calendarViewMode === 'list') {
            btnViewList.classList.add('active');
            btnViewCalendar.classList.remove('active');
        } else {
            btnViewCalendar.classList.add('active');
            btnViewList.classList.remove('active');
        }
    }

    if (calendarViewMode === 'list') {
        // Use date grouping for list view by default so users see exams by day
        sortBy = 'date';
        renderCalendarList(events);
        document.getElementById('calendar-list-view').style.display = '';
        document.getElementById('calendar-grid-view').style.display = 'none';
        // hide month navigation when in list view
        const prevBtn = document.getElementById('prevMonthBtn');
        const nextBtn = document.getElementById('nextMonthBtn');
        const monthLabel = document.getElementById('monthLabel');
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (monthLabel) monthLabel.style.display = 'none';
        // hide sort controls (we always show 과목별 그룹)
        if (sortControls) sortControls.style.display = 'none';
    } else {
        renderMonthlyCalendar(events);
        document.getElementById('calendar-list-view').style.display = 'none';
        document.getElementById('calendar-grid-view').style.display = '';
        // show month navigation in calendar view
        const prevBtn = document.getElementById('prevMonthBtn');
        const nextBtn = document.getElementById('nextMonthBtn');
        const monthLabel = document.getElementById('monthLabel');
        if (prevBtn) prevBtn.style.display = '';
        if (nextBtn) nextBtn.style.display = '';
        if (monthLabel) monthLabel.style.display = '';
        // hide sort controls in calendar view
        if (sortControls) sortControls.style.display = 'none';
    }
}

function renderCalendarList(events) {
    const listEl = document.getElementById('calendar-list');
    listEl.innerHTML = '';

    if (!events || events.length === 0) {
        listEl.innerHTML = '<li style="text-align:center; padding: 20px;">등록된 시험 일정이 없습니다.</li>';
        return;
    }

    // (renderCalendarList uses the shared createCardEventRow helper)

    if (sortBy === 'course') {
        // group by course name (subject format: "CourseName - Title")
        const map = {};
        events.forEach(e => {
            const parts = e.subject.split(' - ');
            let courseName = parts[0] || e.subject;
            // clean courseName to match legend (remove 교수/조교 and phone numbers)
            courseName = courseName.replace(/\s*교수[\s\S]*$/i, '')
                .replace(/\s*조교[\s\S]*$/i, '')
                .replace(/\([^)]*\d{2,3}[-\s]?\d{3,4}[-\s]?\d{4}[^)]*\)/g, '')
                .replace(/\s+/g, ' ').trim();
            const examType = parts[1] || '';
            if (!map[courseName]) map[courseName] = [];
            map[courseName].push(Object.assign({}, e, { examType }));
        });

        // get keys and sort
        let keys = Object.keys(map);
        keys.sort((a, b) => {
            const res = a.localeCompare(b, 'ko');
            return sortOrder === 'asc' ? res : -res;
        });

        // render per course
        keys.forEach(course => {
            const group = map[course];
            // sort events within course by date asc
            group.sort((x, y) => x.start - y.start);

            const li = document.createElement('li');
            li.className = 'course-group-item';

            const header = document.createElement('div');
            header.className = 'course-group-header';

            const title = document.createElement('div');
            title.className = 'course-group-title';

            // 작은 색상 표식을 제일 앞에 추가
            const colorSwatch = document.createElement('div');
            colorSwatch.className = 'course-color-swatch';
            const savedColors = (() => { try { return JSON.parse(localStorage.getItem('hycu_course_colors') || '{}'); } catch (e) { return {} } })();
            const courseColor = savedColors[course] || getOrAssignCourseColor(course);
            colorSwatch.style.background = courseColor;

            // 과목명 텍스트
            const courseName = document.createElement('span');
            courseName.className = 'course-name';
            // 과목명에서 교수/조교 정보 제거
            let cleanCourseName = course
                .replace(/\s*교수[\s\n]+[^\n]+/gi, '')
                .replace(/\s*조교[\s\n]+[^\n]+/gi, '')
                .replace(/\([^)]*\d{2,3}[-\s]?\d{3,4}[-\s]?\d{4}[^)]*\)/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            courseName.innerText = cleanCourseName;

            // 시험 개수 배지
            const countBadge = document.createElement('span');
            countBadge.className = 'course-count-badge';

            // 시험 아이콘 (구글 Material Design 스타일 - assignment/description)
            const examIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            examIcon.setAttribute('width', '12');
            examIcon.setAttribute('height', '12');
            examIcon.setAttribute('viewBox', '0 0 24 24');
            examIcon.setAttribute('fill', 'none');
            examIcon.style.flexShrink = '0';

            // 문서 외곽선
            const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path1.setAttribute('d', 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6z');
            path1.setAttribute('stroke', '#1565C0');
            path1.setAttribute('stroke-width', '1.5');
            path1.setAttribute('fill', 'none');

            // 오른쪽 상단 접힌 부분
            const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path2.setAttribute('d', 'M14 2v6h6');
            path2.setAttribute('stroke', '#1565C0');
            path2.setAttribute('stroke-width', '1.5');
            path2.setAttribute('fill', 'none');
            path2.setAttribute('stroke-linejoin', 'round');

            // 텍스트 라인들
            const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line1.setAttribute('x1', '8');
            line1.setAttribute('y1', '12');
            line1.setAttribute('x2', '16');
            line1.setAttribute('y2', '12');
            line1.setAttribute('stroke', '#1565C0');
            line1.setAttribute('stroke-width', '1.5');
            line1.setAttribute('stroke-linecap', 'round');

            const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line2.setAttribute('x1', '8');
            line2.setAttribute('y1', '16');
            line2.setAttribute('x2', '16');
            line2.setAttribute('y2', '16');
            line2.setAttribute('stroke', '#1565C0');
            line2.setAttribute('stroke-width', '1.5');
            line2.setAttribute('stroke-linecap', 'round');

            examIcon.appendChild(path1);
            examIcon.appendChild(path2);
            examIcon.appendChild(line1);
            examIcon.appendChild(line2);

            const countText = document.createElement('span');
            countText.innerText = group.length;

            countBadge.appendChild(examIcon);
            countBadge.appendChild(countText);

            title.appendChild(colorSwatch);
            title.appendChild(courseName);
            title.appendChild(countBadge);

            const toggleBtn = document.createElement('button');
            toggleBtn.className = 'course-toggle-btn';
            // use icons instead of text for expand/collapse
            toggleBtn.innerHTML = courseExpanded[course] ? getCollapseIcon() : getExpandIcon();
            toggleBtn.title = courseExpanded[course] ? '숨기기' : '보기';

            header.appendChild(title);
            header.appendChild(toggleBtn);
            li.appendChild(header);

            // 한과목 한줄 요약 표시: 이벤트들을 축약해서 한 줄에 보여줌
            const summary = document.createElement('div');
            summary.className = 'course-summary';

            // 요약 텍스트 생성 (각 이벤트에 대해 짧게 표시)
            const tokens = group.map(ev => {
                try {
                    if (ev.isPeriod || ev.isAssignment) {
                        const sd = new Date(ev.start);
                        const ed = new Date(ev.end);
                        const s = `${('0' + (sd.getMonth() + 1)).slice(-2)}/${('0' + sd.getDate()).slice(-2)}`;
                        const e = `${('0' + (ed.getMonth() + 1)).slice(-2)}/${('0' + ed.getDate()).slice(-2)}`;
                        const type = ev.examType || '과제';
                        return `${s}~${e} ${type}`;
                    } else {
                        const sd = new Date(ev.start);
                        const s = `${('0' + (sd.getMonth() + 1)).slice(-2)}/${('0' + sd.getDate()).slice(-2)}`;
                        const type = ev.examType || '시험';
                        return `${s} ${type}`;
                    }
                } catch (e) { return ev.examType || '일정'; }
            });
            const summaryText = document.createElement('div');
            summaryText.className = 'course-summary-text';
            summaryText.innerText = tokens.join(' · ');

            summary.appendChild(summaryText);

            // 클릭하면 상세 펼치기 (기존 토글 동작 유지)
            toggleBtn.addEventListener('click', () => {
                courseExpanded[course] = !courseExpanded[course];
                // toggle will replace group detail display below if user wants to expand
                // For now, when expanded, open a small modal-like list under this item
                if (courseExpanded[course]) {
                    // insert detailed rows
                    const details = document.createElement('div');
                    details.className = 'course-details';
                    details.style.marginTop = '8px';
                    group.forEach(ev => {
                        const row = createCardEventRow(ev, { compact: false });
                        details.appendChild(row);
                    });
                    li.appendChild(details);
                    toggleBtn.innerHTML = getCollapseIcon();
                    toggleBtn.title = '숨기기';
                } else {
                    // remove details with animation
                    const last = li.lastElementChild;
                    if (last && last !== header && last !== summary) {
                        last.classList.add('collapsing');
                        // wait for animation to complete before removing
                        setTimeout(() => {
                            if (last.parentNode === li) li.removeChild(last);
                        }, 300);
                    }
                    toggleBtn.innerHTML = getExpandIcon();
                    toggleBtn.title = '보기';
                }
            });

            li.appendChild(summary);
            listEl.appendChild(li);
        });

    } else {
        // date sort: group by date
        const map = {};
        events.forEach(e => {
            let startMs = null;
            if (typeof e.start === 'number' && !isNaN(e.start)) startMs = e.start;
            else if (typeof e.start === 'string' && e.start.trim() !== '') {
                const n = Number(e.start);
                startMs = !isNaN(n) ? n : Date.parse(e.start.replace(/\./g, '-'));
            }
            if (!startMs) {
                const m = ((e.subject || '') + ' ' + (e.desc || '')).match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
                if (m) startMs = Date.parse(m[1].replace(/\./g, '-'));
            }
            if (!startMs) return;

            const d = new Date(startMs);
            const dateStr = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
            const dateKey = `${d.getFullYear()}-${('0' + (d.getMonth() + 1)).slice(-2)}-${('0' + d.getDate()).slice(-2)}`;
            
            if (!map[dateKey]) map[dateKey] = { label: dateStr, items: [], ms: startMs };
            map[dateKey].items.push(e);
        });

        let keys = Object.keys(map).sort();
        if (sortOrder === 'desc') keys.reverse();

        if (keys.length === 0) {
            listEl.innerHTML = '<li style="text-align:center; padding: 20px; color:#8b95a1;">일정이 없습니다.</li>';
            return;
        }

        keys.forEach(k => {
            const group = map[k];
            const li = document.createElement('li');
            li.style.marginBottom = '20px';
            li.style.listStyle = 'none';
            
            const header = document.createElement('div');
            header.style.fontWeight = '700';
            header.style.fontSize = '15px';
            header.style.color = '#191f28';
            header.style.marginBottom = '12px';
            header.style.paddingLeft = '4px';
            header.innerText = group.label;
            li.appendChild(header);

            group.items.forEach(e => {
                const row = createCardEventRow(e, { compact: false });
                li.appendChild(row);
            });
            listEl.appendChild(li);
        });
    }
}

// course color helpers: load/save mapping and allocate non-colliding colors
// course color helpers moved to ./js/colorManager.js

// convert simple 'hsl(h s% l%)' to hex (best-effort), return null on failure
// hslToHex moved to ./js/utils.js

function renderMonthlyCalendar(events) {
    // render a specific month grid using calendarYear/calendarMonth
    const container = document.getElementById('calendar-grid');
    container.innerHTML = '';
    const now = new Date();
    const year = (typeof calendarYear === 'number') ? calendarYear : now.getFullYear();
    const month = (typeof calendarMonth === 'number') ? calendarMonth : now.getMonth(); // 0-based

    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const startDay = first.getDay(); // 0=Sun
    const daysInMonth = last.getDate();

    // update static month label if present
    const monthLabel = document.getElementById('monthLabel');
    if (monthLabel) monthLabel.innerText = `${year}년 ${month + 1}월`;

    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(7, 1fr)';
    grid.style.gap = '4px';
    // make calendar cells taller so popup shows more of the bars
    // weekday header should be compact; use a smaller header row to save vertical space
    grid.style.gridAutoRows = 'minmax(32px, auto)';
    grid.style.boxSizing = 'border-box';
    grid.style.width = '100%';

    // set a modest minimum popup size (kept smaller for compact layout)
    try { document.body.style.minWidth = '420px'; document.body.style.minHeight = '480px'; } catch (e) { }

    // legend: show course-color mapping and allow changing colors (uses localStorage)
    try {
        // build a compact single-row legend showing only cleaned course titles (no 교수/조교 info)
        const courseNames = Array.from(new Set((events || []).map(ev => {
            const raw = ((ev.subject || '').split(' - ')[0] || ev.subject || '').trim();
            // remove 교수/조교 lines and phone-like parentheses to keep title short
            return raw.replace(/\s*교수[\s\S]*$/i, '')
                .replace(/\s*조교[\s\S]*$/i, '')
                .replace(/\([^)]*\d{2,3}[-\s]?\d{3,4}[-\s]?\d{4}[^)]*\)/g, '')
                .replace(/\s+/g, ' ').trim();
        }).filter(x => x)));
        if (courseNames.length > 0) {
            const legend = document.createElement('div');
            legend.className = 'course-legend-container';

            courseNames.forEach(name => {
                const item = document.createElement('div');
                item.className = 'course-legend-item';
                item.title = '클릭하여 색상 변경';
                item.tabIndex = 0;
                item.setAttribute('role', 'button');

                const sw = document.createElement('div');
                sw.className = 'course-legend-swatch';
                const c = getOrAssignCourseColor(name);
                sw.style.background = c;

                const lbl = document.createElement('div');
                lbl.className = 'course-legend-label';
                lbl.title = name;
                lbl.innerText = name;

                // hidden color input: we'll trigger it when swatch is clicked
                const input = document.createElement('input');
                input.type = 'color';
                input.value = (function (col) {
                    try {
                        if (col.startsWith('hsl')) return hslToHex(col) || '#888888';
                        return col;
                    } catch (e) { return '#888888' }
                })(c);
                input.style.display = 'none';
                input.title = '색상 변경';
                input.addEventListener('input', (ev) => {
                    try {
                        const picked = (ev.target.value || '').toLowerCase();
                        const map = loadCourseColorMap();
                        const used = new Set(Object.keys(map).filter(k => k !== name).map(k => map[k]));
                        let assigned = picked;
                        if (used.has(picked)) {
                            const palette = ['#2563eb', '#7c3aed', '#ef4444', '#059669', '#f59e0b', '#db2777', '#0ea5e9', '#f97316', '#10b981', '#ef3b2d'];
                            const alt = palette.find(c => !used.has(c));
                            if (alt) assigned = alt;
                            else {
                                const hue = (Object.keys(map).length * 47) % 360;
                                const hsl = `hsl(${hue} 72% 50%)`;
                                assigned = hslToHex(hsl) || hsl;
                            }
                        }
                        map[name] = assigned;
                        saveCourseColorMap(map);
                        sw.style.background = assigned;
                        input.value = (typeof assigned === 'string' && assigned.indexOf('hsl') === 0) ? (hslToHex(assigned) || '#888888') : assigned;
                        if (globalEvents) renderCalendar(globalEvents);
                    } catch (e) { }
                });

                // clicking the item triggers the hidden color input
                item.addEventListener('click', () => { try { input.click(); } catch (e) { } });
                item.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); try { input.click(); } catch (e) { } } });

                item.appendChild(sw);
                item.appendChild(lbl);
                item.appendChild(input);
                legend.appendChild(item);
            });
            container.appendChild(legend);
        }
    } catch (e) { /* non-fatal */ }

    // weekday labels
    const wk = ['일', '월', '화', '수', '목', '금', '토'];
    wk.forEach((dn, idx) => {
        const c = document.createElement('div');
        c.style.display = 'flex';
        c.style.alignItems = 'center';
        c.style.justifyContent = 'center';
        c.style.fontSize = '10px';
        c.style.color = idx === 0 ? '#d32f2f' : (idx === 6 ? '#0066cc' : '#495057');
        c.style.fontWeight = '600';
        c.style.padding = '2px 0';
        c.style.minHeight = '24px';
        c.style.lineHeight = '1';
        c.style.background = 'transparent';
        c.style.borderRadius = '4px';
        c.style.letterSpacing = '0.02em';
        c.innerText = dn;
        grid.appendChild(c);
    });

    // blank cells before first day - use the same styling as day cells so sizes remain uniform
    function createEmptyCell() {
        const empty = document.createElement('div');
        empty.style.aspectRatio = 'auto';
        empty.style.height = '65px';
        empty.style.position = 'relative';
        empty.style.padding = '2px 4px';
        empty.style.border = 'none';
        empty.style.borderRadius = '12px';
        empty.style.background = 'transparent';
        empty.style.boxSizing = 'border-box';
        empty.style.minWidth = '0';
        return empty;
    }

    for (let i = 0; i < startDay; i++) {
        grid.appendChild(createEmptyCell());
    }

    // map events by date (YYYY-MM-DD)
    const eventsByDate = {};
    // course colors handled via persistent mapping (getOrAssignCourseColor)
    events.forEach(ev => {
        // coerce start/end to timestamps robustly
        let startMs = null, endMs = null;
        try {
            if (typeof ev.start === 'number' && !isNaN(ev.start)) startMs = ev.start;
            else if (typeof ev.start === 'string' && ev.start.trim() !== '') {
                const n = Number(ev.start);
                startMs = !isNaN(n) ? n : Date.parse(ev.start.replace(/\./g, '-'));
            }
        } catch (e) { startMs = null; }
        try {
            if (typeof ev.end === 'number' && !isNaN(ev.end)) endMs = ev.end;
            else if (typeof ev.end === 'string' && ev.end.trim() !== '') {
                const n = Number(ev.end);
                endMs = !isNaN(n) ? n : Date.parse(ev.end.replace(/\./g, '-'));
            }
        } catch (e) { endMs = null; }

        // if no valid start, try to parse from subject/desc as a fallback
        if (!startMs) {
            try {
                const fallbackText = (ev.subject || '') + ' ' + (ev.desc || '') + ' ' + (ev.duration || '');
                const m = fallbackText.match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
                if (m) startMs = Date.parse(m[1].replace(/\./g, '-'));
            } catch (e) { startMs = null; }
        }

        if (!endMs && startMs) {
            // if event is a period/assignment but end is missing, set end = start
            if (ev.isPeriod || ev.isAssignment) endMs = startMs;
            else endMs = startMs + (60 * 60000);
        }

        if (!startMs) return; // cannot place this event

        const startDate = new Date(startMs);
        const endDate = new Date(endMs);

        // 기간이 있는 이벤트(과제 등)는 기간 동안 모든 날짜에 표시
        if (ev.isPeriod || ev.isAssignment) {
            const currentDate = new Date(startDate);
            currentDate.setHours(0, 0, 0, 0);
            endDate.setHours(23, 59, 59, 999);

            while (currentDate <= endDate) {
                if (currentDate.getFullYear() === year && currentDate.getMonth() === month) {
                    const key = `${year}-${('0' + (month + 1)).slice(-2)}-${('0' + currentDate.getDate()).slice(-2)}`;
                    if (!eventsByDate[key]) eventsByDate[key] = [];
                    // 중복 체크 (subject + startMs)
                    const isDuplicate = eventsByDate[key].some(e => e.subject === ev.subject && Number(e.start) === startMs);
                    if (!isDuplicate) {
                        eventsByDate[key].push(ev);
                    }
                }
                currentDate.setDate(currentDate.getDate() + 1);
            }
        } else {
            // 일반 시험은 시작일에만 표시
            if (startDate.getFullYear() === year && startDate.getMonth() === month) {
                const key = `${year}-${('0' + (month + 1)).slice(-2)}-${('0' + startDate.getDate()).slice(-2)}`;
                if (!eventsByDate[key]) eventsByDate[key] = [];
                eventsByDate[key].push(ev);
            }
        }
    });

    for (let day = 1; day <= daysInMonth; day++) {
        const cell = document.createElement('div');
        // Toss UI style cell (compact & centered)
        cell.style.aspectRatio = 'auto';
        cell.style.height = '65px';
        cell.style.position = 'relative';
        cell.style.padding = '2px 4px';
        cell.style.border = 'none';
        cell.style.borderRadius = '12px';
        cell.style.background = '#f9fafb';
        cell.style.boxSizing = 'border-box';
        cell.style.minWidth = '0';
        cell.style.display = 'flex';
        cell.style.flexDirection = 'column';
        cell.style.alignItems = 'center';
        cell.style.transition = 'transform 0.2s ease, background 0.2s ease';
        cell.style.cursor = 'pointer';

        const key = `${year}-${('0' + (month + 1)).slice(-2)}-${('0' + day).slice(-2)}`;
        const dayHeader = document.createElement('div');
        dayHeader.style.fontSize = '11px';
        dayHeader.style.fontWeight = '600';
        dayHeader.style.textAlign = 'center';
        dayHeader.style.width = '100%';
        dayHeader.style.marginBottom = '2px';
        dayHeader.style.color = '#333';
        dayHeader.innerText = day;
        cell.appendChild(dayHeader);

        const evs = eventsByDate[key] || [];
        if (evs.length > 0) {
            const pillsContainer = document.createElement('div');
            pillsContainer.style.display = 'flex';
            pillsContainer.style.flexDirection = 'column';
            pillsContainer.style.alignItems = 'center';
            pillsContainer.style.gap = '2px';
            pillsContainer.style.width = '100%';

            // limit number of visible pills to 3, show a gray +N if more
            const maxVisible = 3;
            const visible = evs.slice(0, maxVisible);
            visible.forEach(ev => {
                const pill = document.createElement('div');
                pill.style.padding = '1px 2px';
                pill.style.borderRadius = '3px';
                pill.style.fontSize = '9px';
                pill.style.fontWeight = '600';
                pill.style.color = '#fff';
                pill.style.display = 'flex';
                pill.style.justifyContent = 'center';
                pill.style.alignItems = 'center';
                pill.style.width = '90%';
                pill.style.whiteSpace = 'nowrap';
                pill.style.overflow = 'hidden';
                pill.style.textOverflow = 'ellipsis';
                
                let subj = (ev.subject || '').split(' - ')[0];
                subj = subj.replace(/\s*교수[\s\S]*$/i, '')
                    .replace(/\s*조교[\s\S]*$/i, '')
                    .replace(/\([^)]*\d{2,3}[-\s]?\d{3,4}[-\s]?\d{4}[^)]*\)/g, '')
                    .replace(/\s+/g, ' ').trim();
                pill.style.background = getOrAssignCourseColor(subj);
                
                let shortType = ev.examType || (ev.isAssignment ? '과' : '시');
                let shortSubj = subj.substring(0, 3);
                pill.innerText = `${shortSubj}(${shortType[0] || '시'})`;
                
                // tooltip: 과목 - 시험타입 - 간단한 시간
                const shortTypeFull = ev.examType || (ev.isAssignment ? '과제' : '시험');
                let timeText = '';
                try { const sd = new Date(ev.start); timeText = `${sd.getFullYear()}-${('0' + (sd.getMonth() + 1)).slice(-2)}-${('0' + sd.getDate()).slice(-2)}`; } catch (e) { }
                pill.title = `${subj} • ${shortTypeFull} ${timeText}`;
                
                pillsContainer.appendChild(pill);
            });

            if (evs.length > maxVisible) {
                const more = document.createElement('div');
                more.style.padding = '1px 4px';
                more.style.borderRadius = '3px';
                more.style.fontSize = '8px';
                more.style.fontWeight = '700';
                more.style.color = '#4e5968';
                more.style.background = '#e5e8eb';
                more.style.display = 'flex';
                more.style.justifyContent = 'center';
                more.style.alignItems = 'center';
                more.innerText = `+${evs.length - maxVisible}`;
                more.title = `${evs.length - maxVisible}개의 추가 일정`;
                pillsContainer.appendChild(more);
            }

            cell.appendChild(pillsContainer);

            // add hover effect for cells with events
            cell.addEventListener('mouseenter', () => {
                cell.style.background = '#f2f4f6';
                cell.style.transform = 'scale(1.02)';
            });
            cell.addEventListener('mouseleave', () => {
                cell.style.background = '#f9fafb';
                cell.style.transform = 'scale(1)';
                cell.style.boxShadow = 'none';
            });
        }

        if (evs.length > 3) {
            const more = document.createElement('div');
            more.style.fontSize = '11px';
            more.style.color = '#6c757d';
            more.innerText = `외 ${evs.length - 3}건`;
            cell.appendChild(more);
        }

        // append cell (no per-cell click behavior; month events list is shown below)
        grid.appendChild(cell);
    }

    container.appendChild(grid);

    // enforce uniform square height for all created date cells (some browsers/CSS can make them vary)
    // compute available width and set explicit height on next tick so layout is ready
    setTimeout(() => {
        try {
            const gridRect = grid.getBoundingClientRect();
            const gap = 2; // matches grid.style.gap
            const totalGap = gap * 6; // 7 columns => 6 gaps
            // allow smaller minimum cell width so the calendar fits in a more compact popup
            const cellWidth = Math.max(14, Math.floor((gridRect.width - totalGap) / 7));
            // apply height to all grid children that are date cells or empty placeholders (skip weekday header row)
            Array.from(grid.children).forEach((child, idx) => {
                // first 7 children are weekday labels, skip them
                if (idx < 7) return;
                try { child.style.height = cellWidth + 'px'; } catch (e) { }
            });
        } catch (e) { console.warn('calendar size calc failed', e); }
    }, 0);

    // render a month-level event list in the bottom container (all events for this month)
    renderMonthEvents(year, month, events);
}

function renderDayEvents(ymd, evs) {
    const dest = document.getElementById('calendar-day-events');
    if (!dest) return;
    dest.innerHTML = '';
    const header = document.createElement('div');
    header.style.fontWeight = '700';
    header.style.marginBottom = '8px';
    header.style.fontSize = '13px';
    header.style.color = '#003458';
    header.style.paddingBottom = '4px';
    header.style.borderBottom = '1.5px solid #e9ecef';
    header.innerText = ymd;
    dest.appendChild(header);

    if (!evs || evs.length === 0) {
        const p = document.createElement('div');
        p.style.color = '#6c757d';
        p.style.fontSize = '12px';
        p.style.padding = '12px 0';
        p.style.textAlign = 'center';
        p.innerText = '해당 날짜의 일정이 없습니다.';
        dest.appendChild(p);
        return;
    }

    evs.forEach(ev => {
        const row = createCardEventRow(ev, { compact: true });
        dest.appendChild(row);
    });
}

function renderMonthEvents(year, month, events) {
    const dest = document.getElementById('calendar-day-events');
    if (!dest) return;
    dest.innerHTML = '';
    const header = document.createElement('div');
    header.style.fontWeight = '700';
    header.style.marginBottom = '8px';
    header.style.fontSize = '13px';
    header.style.color = '#003458';
    header.style.paddingBottom = '4px';
    header.style.borderBottom = '1.5px solid #e9ecef';
    header.innerText = `${year}년 ${month + 1}월 일정`;
    dest.appendChild(header);

    // include events whose date range intersects this month (start OR period overlapping)
    const monthStart = new Date(year, month, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();
    const items = (events || []).filter(ev => {
        try {
            let s = null, e = null;
            if (typeof ev.start === 'number') s = ev.start;
            else if (typeof ev.start === 'string') s = Number(ev.start) || Date.parse(ev.start.replace(/\./g, '-'));
            if (typeof ev.end === 'number') e = ev.end;
            else if (typeof ev.end === 'string') e = Number(ev.end) || Date.parse(ev.end.replace(/\./g, '-'));
            if (!s) {
                // try to parse from subject/desc
                const m = ((ev.subject || '') + ' ' + (ev.desc || '')).match(/(\d{4}[.\-]\d{1,2}[.\-]\d{1,2})/);
                if (m) s = Date.parse(m[1].replace(/\./g, '-'));
            }
            if (!e) {
                if (ev.isPeriod || ev.isAssignment) e = s;
                else e = s ? s + 60 * 60000 : null;
            }
            if (!s || !e) return false;
            // intersects month?
            return !(e < monthStart || s > monthEnd);
        } catch (e) { return false; }
    }).sort((a, b) => {
        const as = (typeof a.start === 'number') ? a.start : (Number(a.start) || Date.parse(String(a.start || '').replace(/\./g, '-')) || 0);
        const bs = (typeof b.start === 'number') ? b.start : (Number(b.start) || Date.parse(String(b.start || '').replace(/\./g, '-')) || 0);
        return as - bs;
    });

    if (items.length === 0) {
        const p = document.createElement('div');
        p.style.color = '#6c757d';
        p.style.fontSize = '12px';
        p.style.padding = '12px 0';
        p.style.textAlign = 'center';
        p.innerText = '이번 달에는 일정이 없습니다.';
        dest.appendChild(p);
        return;
    }

    items.forEach(ev => {
        const row = createCardEventRow(ev, { compact: true });
        dest.appendChild(row);
    });

    // new: if some events lacked start timestamps, try to parse dates from text and include them
    // map events and try to recover missing dates from text when possible
    function parseDateFromString(text, yearHint, monthHint) {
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

            // match Korean style: 2025년 12월 10일 09:00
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

    // use imported parseDateFromString to recover missing dates from text when possible
    const mapped = (events || []).map(ev => {
        const copy = Object.assign({}, ev);
        if (copy.start && !isNaN(Number(copy.start))) {
            copy._start = Number(copy.start);
        } else {
            const text = ((copy.subject || '') + ' ' + (copy.desc || '')).trim();
            const parsed = parseDateFromString(text, year, month);
            if (parsed) copy._start = parsed;
        }
        return copy;
    });

    const recovered = mapped.filter(ev => {
        try {
            if (!ev._start) return false;
            const d = new Date(ev._start);
            return d.getFullYear() === year && d.getMonth() === month;
        } catch (e) { return false; }
    }).sort((a, b) => (a._start || a.start || 0) - (b._start || b.start || 0));

    // append recovered ones that weren't already listed (avoid duplicates by timestamp+subject)
    const seen = new Set(items.map(it => `${(new Date(it.start)).getTime()}::${it.subject}`));
    recovered.forEach(ev => {
        const key = `${(new Date(ev._start)).getTime()}::${ev.subject}`;
        if (seen.has(key)) return;
        const row = createCardEventRow(ev, { compact: true });
        const highlight = (ev.examType && ev.examType.indexOf('기말') !== -1) || (ev.subject && ev.subject.indexOf('기말') !== -1);
        if (highlight) row.style.background = '#fff8f0';
        dest.appendChild(row);
    });
}

// 작은 SVG 아이콘들 (달력 / 리스트) — 뷰 토글에 사용
function getCalendarIcon() {
    return `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
        `;
}

function getListIcon() {
    return `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="8" y1="6" x2="21" y2="6"></line>
                <line x1="8" y1="12" x2="21" y2="12"></line>
                <line x1="8" y1="18" x2="21" y2="18"></line>
                <line x1="3" y1="6" x2="3.01" y2="6"></line>
                <line x1="3" y1="12" x2="3.01" y2="12"></line>
                <line x1="3" y1="18" x2="3.01" y2="18"></line>
            </svg>
        `;
}

// expand / collapse icons for group toggle (down = expand, up = collapse)
function getExpandIcon() {
    return `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <path d="M7 10l5 5 5-5" stroke="#495057" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
            </svg>
        `;
}

function getCollapseIcon() {
    return `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <path d="M7 14l5-5 5 5" stroke="#495057" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
            </svg>
        `;
}

// attach handlers for sort/view controls (elements exist because script is loaded at end)
(function attachCalendarControls() {
    const sortSelect = document.getElementById('sortBy');
    const sortOrderBtn = document.getElementById('sortOrderBtn');
    const btnViewList = document.getElementById('btnViewList');
    const btnViewCalendar = document.getElementById('btnViewCalendar');

    if (sortSelect) {
        sortSelect.addEventListener('change', (e) => {
            sortBy = e.target.value;
            if (globalEvents) renderCalendar(globalEvents);
        });
    }
    if (sortOrderBtn) {
        sortOrderBtn.addEventListener('click', () => {
            sortOrder = sortOrder === 'asc' ? 'desc' : 'asc';
            sortOrderBtn.innerText = sortOrder === 'asc' ? '오름차순' : '내림차순';
            if (globalEvents) renderCalendar(globalEvents);
        });
    }
    if (btnViewList) {
        btnViewList.addEventListener('click', () => {
            calendarViewMode = 'list';
            btnViewList.classList.add('active');
            btnViewCalendar.classList.remove('active');
            if (globalEvents) renderCalendar(globalEvents);
        });
    }
    if (btnViewCalendar) {
        btnViewCalendar.addEventListener('click', () => {
            calendarViewMode = 'calendar';
            btnViewCalendar.classList.add('active');
            btnViewList.classList.remove('active');
            if (globalEvents) renderCalendar(globalEvents);
        });
    }
    // month navigation (prev/next) — update calendarYear/calendarMonth and re-render
    const prevBtn = document.getElementById('prevMonthBtn');
    const nextBtn = document.getElementById('nextMonthBtn');
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (calendarMonth == null || calendarYear == null) {
                const now = new Date(); calendarYear = now.getFullYear(); calendarMonth = now.getMonth();
            }
            calendarMonth -= 1;
            if (calendarMonth < 0) { calendarMonth = 11; calendarYear -= 1; }
            if (globalEvents) renderMonthlyCalendar(globalEvents);
        });
    }
    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            if (calendarMonth == null || calendarYear == null) {
                const now = new Date(); calendarYear = now.getFullYear(); calendarMonth = now.getMonth();
            }
            calendarMonth += 1;
            if (calendarMonth > 11) { calendarMonth = 0; calendarYear += 1; }
            if (globalEvents) renderMonthlyCalendar(globalEvents);
        });
    }
})();

// 팝업의 학기 선택 UI 연결
// 학기 관련 팝업 컨트롤은 제거되었습니다.

function getVisibleCourses(courses) {
    return (courses || []).filter(c => {
        try {
            const name = (c && c.name) ? String(c.name) : '';
            return name.indexOf('내 정보') === -1;
        } catch (e) {
            return true;
        }
    });
}

function attachCourseActionHandlers(containerEl) {
    containerEl.querySelectorAll('.score-go-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const targetUrl = e.target.getAttribute('data-url') || '';
            if (!targetUrl) return;
            try {
                chrome.tabs.create({ url: targetUrl });
            } catch (err) {
                window.open(targetUrl, '_blank');
            }
        });
    });
}

// 화면 그리기: 시험 점수 확인
function renderExamScores(courses) {
    const listEl = document.getElementById('score-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const visible = getVisibleCourses(courses);
    if (visible.length === 0) {
        listEl.innerHTML = '<p style="text-align:center; padding: 20px;">과목 정보를 찾을 수 없습니다.</p>';
        return;
    }

    visible.forEach(c => {
        const div = document.createElement('div');
        div.className = 'score-item';
        const examUrl = resolveActionUrl(c, 'exam');
        div.innerHTML = `
            <span class="score-name" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                ${examUrl ? `<button class="score-go-btn" data-url="${escapeHtml(examUrl)}">점수확인</button>` : ''}
            </div>
        `;
        listEl.appendChild(div);
    });

    attachCourseActionHandlers(listEl);
}

// 화면 그리기: 과목별 과제/퀴즈/토론/설문 확인
function renderCourseActivities(courses) {
    const listEl = document.getElementById('activities-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const visible = getVisibleCourses(courses);
    if (visible.length === 0) {
        listEl.innerHTML = '<p style="text-align:center; padding: 20px;">과목 정보를 찾을 수 없습니다.</p>';
        return;
    }

    visible.forEach(c => {
        const div = document.createElement('div');
        div.className = 'score-item';
        const quizUrl = resolveActionUrl(c, 'quiz');
        const assignmentUrl = resolveActionUrl(c, 'assignment');
        const forumUrl = resolveActionUrl(c, 'forum');
        const surveyUrl = resolveActionUrl(c, 'survey');

        const hasAny = !!(quizUrl || assignmentUrl || forumUrl || surveyUrl);
        if (!hasAny) return;

        div.innerHTML = `
            <span class="score-name" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                ${assignmentUrl ? `<button class="score-go-btn" data-url="${escapeHtml(assignmentUrl)}">과제</button>` : ''}
                ${quizUrl ? `<button class="score-go-btn" data-url="${escapeHtml(quizUrl)}">퀴즈</button>` : ''}
                ${forumUrl ? `<button class="score-go-btn" data-url="${escapeHtml(forumUrl)}">토론</button>` : ''}
                ${surveyUrl ? `<button class="score-go-btn" data-url="${escapeHtml(surveyUrl)}">설문</button>` : ''}
            </div>
        `;
        listEl.appendChild(div);
    });

    if (!listEl.children.length) {
        listEl.innerHTML = '<p style="text-align:center; padding: 20px;">확인 가능한 과제/퀴즈/토론/설문 항목이 없습니다.</p>';
        return;
    }

    attachCourseActionHandlers(listEl);
}

function buildICS(events) {
    // Build ICS (improved compatibility for Android/Samsung)
    // Use UTC times (with trailing Z), include UID and DTSTAMP, and escape text fields.
    const pad = (n) => String(n).padStart(2, '0');
    const toICalUTC = (d) => {
        const dt = new Date(d);
        return dt.getUTCFullYear()
            + pad(dt.getUTCMonth() + 1)
            + pad(dt.getUTCDate())
            + 'T'
            + pad(dt.getUTCHours())
            + pad(dt.getUTCMinutes())
            + pad(dt.getUTCSeconds())
            + 'Z';
    };
    const escapeText = (s) => {
        if (!s && s !== 0) return '';
        return String(s)
            .replace(/\\/g, '\\\\')
            .replace(/\n/g, '\\n')
            .replace(/,/g, '\\,')
            .replace(/;/g, '\\;');
    };

    // include timezone header for better client compatibility
    const tz = (Intl && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
    let ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//HYCU Extension//KR\r\nCALSCALE:GREGORIAN\r\n';
    if (tz) ics += `X-WR-TIMEZONE:${tz}\r\n`;
    const masterStamp = toICalUTC(new Date());

    events.forEach((e, idx) => {
        const uid = `hycu-${Date.now()}-${Math.random().toString(36).slice(2)}-${idx}@hycu`;
        const dtstart = toICalUTC(e.start);
        const dtend = toICalUTC(e.end);
        // Extract clean course name: subjects typically like "CourseName - ..."
        const rawSubj = e.subject || '';
        let courseName = rawSubj.split(/\s*-\s*/)[0] || rawSubj;
        // remove trailing professor/ta labels and parenthetical phone/text noise
        courseName = courseName.replace(/\s*교수[\s\S]*$/i, '');
        courseName = courseName.replace(/\s*조교[\s\S]*$/i, '');
        courseName = courseName.replace(/\([^\)]*\)/g, '');
        courseName = courseName.replace(/\[[^\]]*\]/g, '');
        courseName = courseName.replace(/[0-9\-]{3,}/g, '');
        courseName = courseName.replace(/\s+/g, ' ').trim();
        const summary = escapeText(courseName || rawSubj);
        const description = escapeText(e.desc || e.extra1 || '');

        ics += 'BEGIN:VEVENT\r\n';
        ics += `UID:${uid}\r\n`;
        ics += `DTSTAMP:${masterStamp}\r\n`;
        ics += `DTSTART:${dtstart}\r\n`;
        ics += `DTEND:${dtend}\r\n`;
        ics += `SUMMARY:${summary}\r\n`;
        if (description) ics += `DESCRIPTION:${description}\r\n`;
        ics += 'END:VEVENT\r\n';
    });

    ics += 'END:VCALENDAR\r\n';
    return ics;
}

// ICS 다운로드 함수
async function downloadICS(events) {
    const ics = buildICS(events);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    try {
        const link = await uploadToTmpfiles(blob);
        const a = document.createElement('a');
        a.href = link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    } catch (err) {
        // 업로드 실패 시 기존 로컬 Blob 다운로드를 폴백으로 유지
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const nowForName = new Date();
        const yy = String(nowForName.getFullYear()).slice(-2);
        const mm = String(nowForName.getMonth() + 1).padStart(2, '0');
        const dd = String(nowForName.getDate()).padStart(2, '0');
        a.download = `hycu_calendar_${yy}${mm}${dd}.ics`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}


async function uploadIcsAndRenderQr(events) {
    if (!events || events.length === 0) {
        alert('QR을 만들 일정이 없습니다.');
        return;
    }

    // iOS 안내문구 alert (최초 1회만)
    if (!window.__hycuQrNoticeShown) {
        alert('※ iOS 카메라로 스캔 시 구독형으로 인식될 수 있습니다.\n반드시 링크를 길게 눌러 \'복사 후 사파리 또는 크롬에 붙여넣기\' 하세요.\n구독형으로 저장될 경우 링크 만료로 인해 일정이 제대로 추가되지 않을 수 있습니다.');
        window.__hycuQrNoticeShown = true;
    }

    const qrSection = document.getElementById('qrSection');
    const qrStatus = document.getElementById('qrStatus');
    const qrProgressWrap = document.getElementById('qrProgressWrap');
    const qrProgressBar = document.getElementById('qrProgressBar');
    const qrProgressText = document.getElementById('qrProgressText');
    const qrImage = document.getElementById('qrcode-image');
    const qrCopyLinkBtn = document.getElementById('qrCopyLinkBtn');
    const qrPlatformActions = document.getElementById('qrPlatformActions');
    const iosOpenLink = document.getElementById('iosOpenLink');
    const androidOpenLink = document.getElementById('androidOpenLink');

    if (!qrSection || !qrStatus || !qrProgressWrap || !qrProgressBar || !qrProgressText || !qrImage || !qrCopyLinkBtn || !qrPlatformActions || !iosOpenLink || !androidOpenLink) {
        console.error('QR UI 요소를 찾을 수 없습니다.');
        return;
    }

    const setQrProgress = (percent, message) => {
        const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
        qrProgressWrap.style.display = '';
        qrProgressText.style.display = '';
        qrProgressBar.style.width = `${clamped}%`;
        qrProgressText.innerText = `${Math.round(clamped)}%`;
        if (message) qrStatus.innerText = message;
    };

    qrSection.style.display = 'block';
    qrStatus.style.display = '';
    setQrProgress(0, 'ICS 파일을 업로드하는 중입니다...');
    qrImage.style.display = 'none';
    qrImage.removeAttribute('src');
    qrCopyLinkBtn.style.display = 'none';
    qrCopyLinkBtn.onclick = null;
    qrPlatformActions.style.display = 'none';
    iosOpenLink.removeAttribute('href');
    androidOpenLink.removeAttribute('href');
    iosOpenLink.style.display = 'none';
    androidOpenLink.style.display = 'none';

    try {
        const ics = buildICS(events);
        const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
        setQrProgress(20, 'tmpfiles.org로 업로드 중...');
        const link = await uploadToTmpfiles(blob);
        setQrProgress(80, 'QR 코드를 생성하는 중입니다...');
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=2&ecc=L&data=${encodeURIComponent(link)}`;
        qrImage.src = qrUrl;
        qrImage.style.display = 'block';
        qrCopyLinkBtn.style.display = 'flex';
        qrCopyLinkBtn.onclick = () => {
            navigator.clipboard.writeText(link).then(() => {
                const originalText = qrCopyLinkBtn.querySelector('span').innerText;
                qrCopyLinkBtn.querySelector('span').innerText = '복사 완료!';
                setTimeout(() => qrCopyLinkBtn.querySelector('span').innerText = originalText, 2000);
            });
        };
        qrPlatformActions.style.display = 'none';
        setQrProgress(100, 'QR 생성 완료');
        qrStatus.innerText = 'QR을 스캔하면 .ics 파일이 다운로드됩니다.';
    } catch (error) {
        console.error('QR 링크 생성 실패:', error);
        const msg = error && error.message ? error.message : '잠시 후 다시 시도해 주세요.';
        qrStatus.innerText = `QR 생성에 실패했습니다. ${msg}`;
        qrProgressWrap.style.display = 'none';
        qrProgressText.style.display = 'none';
    }
}
// tmpfiles.org 업로드 함수
async function uploadToTmpfiles(blob) {
    const formData = new FormData();
    formData.append('file', blob, 'hycu-event.ics');
    const res = await fetch('https://tmpfiles.org/api/v1/upload', {
        method: 'POST',
        body: formData
    });
    if (!res.ok) throw new Error(`tmpfiles HTTP ${res.status}`);
    const data = await res.json();
    const raw = data && data.data && data.data.url ? String(data.data.url) : '';
    if (!raw) throw new Error('tmpfiles 응답 형식 오류');
    return raw.replace('http://tmpfiles.org/', 'https://tmpfiles.org/dl/');
}

// QR 관련 기능 제거: generateQRFromEvents, showLargeDataFallback, generateQR


// scrapPageData moved to ./js/scraper.js and is imported at the top

// 실패 화면 버튼 연결 (팝업이 로드된 시점에 즉시 실행)
(function attachFailHandlers() {
    const retry = document.getElementById('retryBtn');
    if (retry) retry.addEventListener('click', () => {
        // 재시도: 마지막 모드로 다시 시도
        if (lastMode) {
            showLoadingUI();
            // 약간의 지연을 줘서 UI 반영
            setTimeout(() => executeScriptInTab(lastMode), 200);
        } else {
            switchView('view-main');
        }
    });

    const failBack = document.getElementById('failBackBtn');
    if (failBack) failBack.addEventListener('click', () => {
        clearLoadingTimer();
        switchView('view-main');
    });
    
    const topBackBtn = document.getElementById('topBackBtn');
    if (topBackBtn) topBackBtn.addEventListener('click', () => {
        clearLoadingTimer();
        switchView('view-main');
    });

    const topHomeBtn = document.getElementById('topHomeBtn');
    if (topHomeBtn) topHomeBtn.addEventListener('click', () => {
        clearLoadingTimer();
        switchView('view-main');
    });
})();