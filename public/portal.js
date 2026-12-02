const main = document.querySelector('#main');
let csrf = '';
let challengeId = '';
let challengePurpose = '';
let selectedPortal = 'admin';

async function api(path, body) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || 'We could not complete that request. Please try again.');
  if (data.csrf) csrf = data.csrf;
  return data;
}

function esc(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function message(text = '', kind = 'error') { const el = document.querySelector('#notice'); if (el) { el.textContent = text; el.className = text ? `notice ${kind}` : 'notice'; } }

function renderWelcome() {
  main.closest('#app').classList.remove('signed-in');
  main.innerHTML = `<section class="welcome-grid">
    <div class="welcome-copy"><div class="eyebrow"><span></span> Hostel life, made simpler</div><h1>A better way to<br><em>feel at home.</em></h1><p>One secure place to stay connected with your hostel, your records, and the people who support you.</p><div class="trust-row"><span>✦ Built for real hostel teams</span><span>⌂ Student-first access</span></div></div>
    <section class="entry-card"><div class="card-heading"><span class="eyebrow">WELCOME TO HAVEN</span><h2>Choose your portal</h2><p>Continue as a hostel administrator or student.</p></div><div class="portal-options">
      <button class="portal-choice" data-role="admin"><span class="choice-icon">⌂</span><span><strong>Hostel admin</strong><small>Set up or manage your hostel</small></span><b>→</b></button>
      <button class="portal-choice" data-role="student"><span class="choice-icon student-icon">◉</span><span><strong>Student</strong><small>Join your hostel or sign in</small></span><b>→</b></button>
    </div><div class="card-bottom"><span class="lock">⌑</span> Your account is verified by phone</div></section>
  </section>`;
  main.querySelectorAll('[data-role]').forEach(button => button.addEventListener('click', () => { selectedPortal = button.dataset.role; selectedPortal === 'admin' ? renderAdminEntry() : renderStudentEntry(); }));
}

function renderAdminEntry(adminMode = 'create') {
  main.innerHTML = `<section class="form-layout"><button class="back" id="back">← Back</button><div class="form-card"><div class="eyebrow">HOSTEL ADMIN PORTAL</div><h1 id="form-title">Create your workspace</h1><p class="form-intro" id="form-intro">Start a secure space for your hostel team and students.</p><div class="mode-switch"><button class="${adminMode === 'create' ? 'active' : ''}" id="mode-create">Create workspace</button><button id="mode-login">Sign in</button></div><div id="entry-fields"></div><div id="notice" class="notice" role="status"></div></div></section>`;
  document.querySelector('#back').onclick = renderWelcome;
  document.querySelector('#mode-create').onclick = () => renderAdminEntry('create');
  document.querySelector('#mode-login').onclick = () => renderAdminEntry('login');
  const fields = document.querySelector('#entry-fields');
  if (adminMode === 'create') {
    document.querySelector('#mode-create').classList.add('active');
    fields.innerHTML = `<form id="begin-form"><label>Hostel or workspace name<input name="workspace_name" placeholder="e.g. Sunrise Hostel" required minlength="2"></label><label>Workspace type<select name="kind"><option value="independent">Independent hostel</option><option value="college_hostel">College hostel</option></select></label><label>Your full name<input name="full_name" autocomplete="name" placeholder="Name of the administrator" required minlength="2"></label><label>Phone number<input name="phone" type="tel" autocomplete="tel" placeholder="+91 98765 43210" required></label><button class="primary" type="submit">Continue with phone verification <span>→</span></button></form>`;
  } else {
    document.querySelector('#form-title').textContent = 'Welcome back';
    document.querySelector('#form-intro').textContent = 'Sign in to the workspace you administer.';
    document.querySelector('#mode-login').classList.add('active');
    fields.innerHTML = `<form id="begin-form"><label>Phone number<input name="phone" type="tel" autocomplete="tel" placeholder="+91 98765 43210" required></label><button class="primary" type="submit">Send sign-in code <span>→</span></button></form>`;
  }
  fields.querySelector('form').addEventListener('submit', event => startChallenge(event, adminMode === 'create' ? '/api/portal/admin/register' : '/api/portal/login', adminMode === 'create' ? 'admin_register' : 'login'));
}

function renderStudentEntry() {
  main.innerHTML = `<section class="form-layout"><button class="back" id="back">← Back</button><div class="form-card"><div class="eyebrow">STUDENT PORTAL</div><h1>Join your hostel</h1><p class="form-intro">Use your student ID and registered phone number.</p><div class="mode-switch"><button class="active" id="mode-join">First time here</button><button id="mode-login">Already joined</button></div><div id="entry-fields"></div><div id="notice" class="notice" role="status"></div></div></section>`;
  document.querySelector('#back').onclick = renderWelcome;
  const fields = document.querySelector('#entry-fields');
  const draw = mode => {
    document.querySelector('#mode-join').classList.toggle('active', mode === 'join');
    document.querySelector('#mode-login').classList.toggle('active', mode === 'login');
    document.querySelector('h1').textContent = mode === 'join' ? 'Join your hostel' : 'Welcome back';
    document.querySelector('.form-intro').textContent = mode === 'join' ? 'Use your student ID and registered phone number.' : 'Sign in with the phone number linked to your student account.';
    fields.innerHTML = `<form id="begin-form">${mode === 'join' ? '<label>Student ID<input name="student_code" placeholder="Your student ID" required></label>' : ''}<label>Phone number<input name="phone" type="tel" autocomplete="tel" placeholder="+91 98765 43210" required></label><button class="primary" type="submit">${mode === 'join' ? 'Verify and join' : 'Send sign-in code'} <span>→</span></button></form>`;
    fields.querySelector('form').addEventListener('submit', event => startChallenge(event, mode === 'join' ? '/api/portal/student/join' : '/api/portal/login', mode === 'join' ? 'student_join' : 'login'));
  };
  document.querySelector('#mode-join').onclick = () => draw('join');
  document.querySelector('#mode-login').onclick = () => draw('login');
  draw('join');
  const apply = document.createElement('button');
  apply.className = 'quiet-button apply-link';
  apply.textContent = 'Apply for a room';
  apply.onclick = renderApplication;
  fields.after(apply);
}

function renderApplication() {
  main.innerHTML = `<section class="form-layout">
    <button class="back" id="back">← Back</button>
    <div class="form-card"><h1>Apply for a room</h1>
      <form id="application-form">
        <label>Hostel name<input name="hostel_name" maxlength="100" required></label>
        <label>Full name<input name="full_name" autocomplete="name" maxlength="100" required></label>
        <label>Phone number<input name="phone" type="tel" autocomplete="tel" placeholder="+91 98765 43210" required></label>
        <label>Note for the hostel (optional)<textarea name="note" maxlength="600" rows="3"></textarea></label>
        <button class="primary">Send application</button>
      </form>
      <div id="notice" class="notice" role="status"></div>
    </div></section>`;
  main.querySelector('#back').onclick = renderStudentEntry;
  const form = main.querySelector('#application-form');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await api('/api/portal/admissions', Object.fromEntries(new FormData(form)));
      form.hidden = true;
      message('Application sent. Contact the hostel for your student ID after approval.', 'success');
    } catch (error) {
      message(error.message);
      button.disabled = false;
    }
  };
}

async function startChallenge(event, endpoint, purpose) {
  event.preventDefault(); const form = new FormData(event.currentTarget), body = Object.fromEntries(form.entries());
  const button = event.currentTarget.querySelector('button'); button.disabled = true; message('');
  try {
    const result = await api(endpoint, { ...body, role: selectedPortal }); challengeId = result.challenge_id; challengePurpose = purpose;
    renderOtp(result.developmentCode || '');
  } catch (error) { message(error.message); button.disabled = false; }
}

function renderOtp(developmentCode) {
  main.innerHTML = `<section class="form-layout"><button class="back" id="back">← Back</button><div class="form-card otp-card"><div class="otp-symbol">✉</div><div class="eyebrow">PHONE VERIFICATION</div><h1>${developmentCode ? 'Preview verification' : 'Check your phone'}</h1><p class="form-intro">${developmentCode ? 'Enter the preview code below.' : 'Enter the code sent by SMS.'} It expires in five minutes.</p>${developmentCode ? `<div class="dev-code"><span>Local preview code</span><strong>${esc(developmentCode)}</strong><small>Connect an SMS provider before production.</small></div>` : ''}<form id="verify-form"><label>Verification code<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></label><button class="primary" type="submit">Verify and continue <span>→</span></button></form><div id="notice" class="notice" role="status"></div></div></section>`;
  document.querySelector('#back').onclick = () => selectedPortal === 'admin' ? renderAdminEntry(challengePurpose === 'login' ? 'login' : 'create') : renderStudentEntry();
  document.querySelector('#verify-form').addEventListener('submit', async event => {
    event.preventDefault(); const code = new FormData(event.currentTarget).get('code'), button = event.currentTarget.querySelector('button'); button.disabled = true; message('');
    try {
      const endpoint = challengePurpose === 'login' ? '/api/portal/login/verify' : '/api/portal/otp/verify';
      const verification = { challenge_id: challengeId, purpose: challengePurpose, code };
      const result = await api(endpoint, verification);
      if (result.workspaces) renderWorkspaceChoice(result.workspaces, endpoint, verification, developmentCode);
      else await renderDashboard();
    }
    catch (error) { message(error.message); button.disabled = false; }
  });
}

function renderWorkspaceChoice(workspaces, endpoint, verification, developmentCode) {
  main.innerHTML = `<section class="form-layout"><button class="back" id="back">← Back</button>
    <div class="form-card"><h1>Choose your hostel</h1>
      <form id="select-workspace">
        <label>Hostel<select name="tenant_id" required><option value="">Select a hostel</option>
          ${workspaces.map(workspace => `<option value="${esc(workspace.id)}">${esc(workspace.name)}</option>`).join('')}
        </select></label>
        <button class="primary">Continue</button>
      </form>
      <div id="notice" class="notice" role="status"></div>
    </div></section>`;
  main.querySelector('#back').onclick = () => renderOtp(developmentCode);
  const form = main.querySelector('#select-workspace');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const tenant_id = new FormData(form).get('tenant_id');
      await api(endpoint, { ...verification, tenant_id });
      await renderDashboard();
    } catch (error) {
      message(error.message);
      button.disabled = false;
    }
  };
}

const workspaceIcons = {
  Overview: '⌂', Students: '♙', Admissions: '↳', Attendance: '✓', Fees: '₹',
  Facilities: '▥', Support: '◌', 'Ask Haven': '✦', 'My profile': '◎'
};

async function renderDashboard(bootstrap) {
  const { profile, assistant_enabled, upi_enabled } = bootstrap || (await api('/api/portal/bootstrap'));
  if (!profile) return renderWelcome();
  const admin = profile.role === 'admin';
  const pages = admin
    ? ['Overview', 'Students', 'Admissions', 'Attendance', 'Fees', 'Facilities', 'Support']
    : ['Overview', 'My profile', 'Attendance', 'Fees', 'Facilities', 'Support'];
  if (assistant_enabled) pages.push('Ask Haven');
  const role = admin ? 'Hostel admin' : 'Student';
  const initial = esc(profile.full_name.slice(0, 1).toUpperCase());
  main.closest('#app').classList.add('signed-in');
  main.innerHTML = `<div class="workspace">
    <aside class="workspace-side">
      <div class="workspace-brand"><span class="workspace-mark" aria-hidden="true">H</span><strong>haven</strong></div>
      <div class="workspace-identity"><strong>${esc(profile.tenant_name)}</strong><small>${role} portal</small></div>
      <nav class="workspace-nav" aria-label="Workspace">
        ${pages.map(page => `<button type="button" data-page="${page}"><span class="nav-icon" aria-hidden="true">${workspaceIcons[page]}</span>${page}</button>`).join('')}
      </nav>
    </aside>
    <div class="workspace-main">
      <header class="workspace-bar">
        <div class="workspace-location"><span>${esc(profile.tenant_name)}</span><span aria-hidden="true">/</span><strong data-current-page>Overview</strong></div>
        <div class="workspace-account"><span class="student-avatar" aria-hidden="true">${initial}</span>
          <div><strong>${esc(profile.full_name)}</strong><small>${role}</small></div>
          <button class="quiet-button" id="signout" type="button">Sign out</button>
        </div>
      </header>
      <div class="workspace-body">
        <p id="workspace-status" class="notice error" role="status"></p>
        <div class="workspace-pages"></div>
      </div>
    </div>
  </div>`;
  const workspace = main.querySelector('.workspace');
  const host = workspace.querySelector('.workspace-pages');
  const mounted = new Map();
  const navigation = [...workspace.querySelectorAll('[data-page]')];
  let activePage;

  function openPage(name, focus = true) {
    if (!pages.includes(name)) return;
    let page = mounted.get(name);
    if (!page) {
      const panel = document.createElement('section');
      panel.className = 'workspace-page';
      panel.hidden = true;
      host.append(panel);
      if (name !== 'Overview') {
        panel.innerHTML = `<div class="workspace-page-heading"><h1 tabindex="-1">${name}</h1></div>`;
      }
      let refresh;
      switch (name) {
        case 'Overview': refresh = mountOverview(panel, profile, openPage); break;
        case 'Students': refresh = mountStudents(panel); break;
        case 'My profile': mountStudentProfile(panel, profile); break;
        case 'Support': refresh = mountSupport(panel, admin); break;
        case 'Ask Haven': mountAssistant(panel, () => openPage('Support')); break;
        default: refresh = mountOperations(panel, admin, name, upi_enabled); break;
      }
      page = { panel, refresh };
      mounted.set(name, page);
    }
    if (activePage) mounted.get(activePage).panel.hidden = true;
    page.panel.hidden = false;
    activePage = name;
    workspace.querySelector('[data-current-page]').textContent = name;
    navigation.forEach(button => {
      if (button.dataset.page === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    page.refresh?.();
    if (focus) page.panel.querySelector('h1')?.focus();
    return page.panel;
  }

  navigation.forEach(button => { button.onclick = () => { if (activePage !== button.dataset.page) openPage(button.dataset.page); }; });
  const signOut = workspace.querySelector('#signout');
  signOut.onclick = async () => {
    signOut.disabled = true;
    try { await api('/api/portal/logout', {}); renderWelcome(); }
    catch (error) {
      workspace.querySelector('#workspace-status').textContent = error.message;
      signOut.disabled = false;
    }
  };
  openPage('Overview', false);
}

const workspaceMoney = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const workspaceDate = value => new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata'
}).format(new Date(value));
const supportStates = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };

function mountOverview(panel, profile, openPage) {
  const admin = profile.role === 'admin';
  const name = profile.full_name.trim().split(/\s+/)[0];
  const stats = admin
    ? [['Students', 'Active students', 'roster'], ['Admissions', 'Pending applications', 'applications'], ['Support', 'Open requests', 'requests']]
    : [['My profile', 'Room', 'room'], ['Fees', 'Fees due', 'unpaid'], ['Support', 'Open requests', 'requests']];
  panel.innerHTML = `<div class="workspace-hero">
    <div class="workspace-hero-copy"><span>${esc(profile.tenant_name)}</span><h1 tabindex="-1">Welcome, ${esc(name)}</h1>
      <time datetime="${new Date().toISOString()}">${workspaceDate(Date.now())}</time></div>
    <div class="workspace-arches" aria-hidden="true"><i></i><i></i><i></i></div>
  </div>
  <div class="workspace-stats">
    ${stats.map(([page, label, id]) => `<button type="button" class="workspace-stat" data-open-page="${page}">
      <span class="stat-icon" aria-hidden="true">${workspaceIcons[page]}</span>
      <span class="stat-label">${label}</span><strong data-stat="${id}">${id === 'room' ? esc(profile.room_label || 'Unassigned') : '…'}</strong>
      <span class="stat-arrow" aria-hidden="true">↗</span></button>`).join('')}
  </div>
  <div class="overview-grid">
    <section class="module-card overview-card">
      <div class="workspace-card-heading"><h2>Recent support requests</h2><button class="text-button" data-open-page="Support" type="button">View all <span aria-hidden="true">→</span></button></div>
      <div data-recent-requests aria-live="polite"><p class="empty-state">Loading requests…</p></div>
    </section>
    <section class="module-card overview-card">
      <div class="workspace-card-heading"><h2>Shortcuts</h2></div>
      <div class="shortcut-list">
        ${(admin ? [['Attendance', 'Mark attendance'], ['Fees', 'Manage fees'], ['Facilities', 'Update facilities']] : [['Attendance', 'Check attendance'], ['Facilities', 'Check facilities'], ['Support', 'Get help']]).map(([page, label]) =>
          `<button data-open-page="${page}" type="button"><span class="nav-icon" aria-hidden="true">${workspaceIcons[page]}</span>${label}<span class="shortcut-arrow" aria-hidden="true">→</span></button>`).join('')}
      </div>
    </section>
  </div>`;
  panel.querySelectorAll('[data-open-page]').forEach(button => { button.onclick = () => openPage(button.dataset.openPage); });
  const setStat = (key, value) => { panel.querySelector(`[data-stat="${key}"]`).textContent = value; };
  const recent = panel.querySelector('[data-recent-requests]');
  let revision = 0;
  return async () => {
    const current = ++revision;
    const [operations, support] = await Promise.allSettled([api('/api/portal/operations'), api('/api/portal/support')]);
    if (current !== revision) return;
    if (admin) {
      setStat('roster', operations.status === 'fulfilled' ? operations.value.students.length : 'Unavailable');
      setStat('applications', operations.status === 'fulfilled' ? operations.value.admissions.filter(item => item.status === 'pending').length : 'Unavailable');
    } else {
      const outstanding = operations.status === 'fulfilled'
        ? operations.value.fees.reduce((total, fee) => total + (fee.paid_at ? 0 : fee.amount_paise), 0)
        : null;
      setStat('unpaid', outstanding === null ? 'Unavailable' : workspaceMoney.format(outstanding / 100));
    }
    if (support.status !== 'fulfilled') {
      setStat('requests', 'Unavailable');
      recent.innerHTML = `<p class="empty-state">${esc(support.reason.message)}</p>`;
      return;
    }
    const { requests } = support.value;
    setStat('requests', requests.filter(item => item.status !== 'resolved').length);
    recent.innerHTML = requests.length ? requests.slice(0, 3).map(request =>
      `<div class="overview-request"><div><strong>${esc(request.subject)}</strong><small>${workspaceDate(request.updated_at)}</small></div>
        <span class="status-dot" data-state="${esc(request.status)}">${supportStates[request.status]}</span></div>`
    ).join('') : '<p class="empty-state">No support requests yet.</p>';
  };
}

function mountStudentProfile(panel, profile) {
  panel.insertAdjacentHTML('beforeend', `<section class="module-card profile-card">
    <div class="profile-identity"><span class="student-avatar" aria-hidden="true">${esc(profile.full_name.slice(0, 1).toUpperCase())}</span>
      <h2>${esc(profile.full_name)}</h2></div>
    <dl class="profile-grid">
      <div><dt>Student ID</dt><dd>${esc(profile.student_code)}</dd></div>
      <div><dt>Hostel</dt><dd>${esc(profile.tenant_name)}</dd></div>
      <div><dt>Room</dt><dd>${esc(profile.room_label || 'Unassigned')}</dd></div>
      <div><dt>Registered phone</dt><dd>${esc(profile.phone)}</dd></div>
    </dl></section>`);
}

function mountStudents(panel) {
  panel.insertAdjacentHTML('beforeend', `<div class="workspace-split">
    <section class="module-card roster-card">
      <div class="workspace-card-heading"><h2>Roster</h2><span id="roster-count" class="count-pill">…</span></div>
      <label class="roster-search">Search students<input type="search" placeholder="Name, student ID, or room"></label>
      <div id="roster-list" class="roster-list" aria-live="polite"><p class="empty-state">Loading students…</p></div>
    </section>
    <section class="module-card"><h2>Add a student</h2>
      <form id="student-form">
        <label>Full name<input name="full_name" minlength="2" maxlength="100" required></label>
        <label>Student ID<input name="student_code" minlength="2" maxlength="64" required></label>
        <label>Phone number<input name="phone" type="tel" placeholder="+91 98765 43210" required></label>
        <label>Room (optional)<input name="room_label" maxlength="100"></label>
        <button class="primary" type="submit">Add student</button>
      </form><div class="notice" role="status"></div>
    </section></div>`);
  const search = panel.querySelector('input[type="search"]');
  const list = panel.querySelector('#roster-list');
  const count = panel.querySelector('#roster-count');
  let students = [];
  let loaded = false;
  function draw() {
    if (!loaded) return;
    const query = search.value.trim().toLowerCase();
    const matches = students.filter(student => [student.full_name, student.student_code, student.room_label].some(value => String(value || '').toLowerCase().includes(query)));
    count.textContent = query ? `${matches.length} / ${students.length}` : students.length;
    list.innerHTML = matches.length ? matches.map(student => `<div class="roster-row">
      <span class="student-avatar" aria-hidden="true">${esc(student.full_name.slice(0, 1).toUpperCase())}</span>
      <div class="roster-info"><strong>${esc(student.full_name)}</strong><small>${esc(student.student_code)}${student.room_label ? ` · ${esc(student.room_label)}` : ''}</small></div>
      <span class="status-dot">${student.status === 'active' ? 'Active' : 'Inactive'}</span></div>`).join('') :
      `<p class="empty-state">${query ? 'No matches.' : 'No students added yet.'}</p>`;
  }
  async function refresh() {
    try {
      ({ students } = await api('/api/portal/roster'));
      loaded = true;
      draw();
    } catch (error) {
      loaded = false;
      count.textContent = '—';
      list.innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
    }
  }
  search.oninput = draw;
  const form = panel.querySelector('#student-form');
  const notice = panel.querySelector('.notice');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    const body = Object.fromEntries(new FormData(form));
    button.disabled = true;
    notice.textContent = '';
    try {
      await api('/api/portal/students', body);
      form.reset();
      notice.className = 'notice success';
      notice.textContent = 'Student added.';
      await refresh();
    } catch (error) {
      notice.className = 'notice error';
      notice.textContent = error.message;
    } finally { button.disabled = false; }
  };
  mountRosterImport(panel.querySelector('.roster-card'), refresh);
  return refresh;
}

function mountAssistant(host, openSupport) {
  const panel = document.createElement('section');
  panel.className = 'module-card assistant-card';
  panel.innerHTML = `<form><p>Your question and relevant hostel records are sent to the AI provider.</p>
      <label>Your question<textarea name="question" required minlength="2" maxlength="1000" rows="3"></textarea></label>
      <button class="primary">Ask</button></form>
    <p class="request-description" role="status"></p>`;
  host.append(panel);
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role="status"]');
  const button = form.querySelector('button');
  form.onsubmit = async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    button.disabled = true;
    status.textContent = 'Looking up your hostel records…';
    try {
      const result = await api('/api/portal/assistant', body);
      if (result.draft) {
        const support = openSupport().querySelector('#new-request');
        if (support.elements.subject.value || support.elements.description.value) {
          status.textContent = `Suggested draft\n${result.draft.subject}\n${result.draft.description}`;
          support.parentElement.querySelector('[role="status"]').textContent = 'Your existing request draft was kept. Return to Ask Haven to see the suggested draft.';
          support.querySelector('[name="subject"]').focus();
        } else {
          support.elements.subject.value = result.draft.subject;
          support.elements.description.value = result.draft.description;
          status.textContent = 'Draft ready. Review it and choose Send request.';
          support.parentElement.querySelector('[role="status"]').textContent = status.textContent;
          support.elements.subject.focus();
        }
      } else status.textContent = result.answer;
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
}

function mountRosterImport(host, refresh) {
  const section = document.createElement('details');
  section.className = 'roster-import';
  section.innerHTML = `<summary>Import a roster from CSV</summary><form>
    <p>Columns: full_name, student_code, phone. Optional: room_label, email.</p>
    <label>CSV file <input type="file" name="csv" accept=".csv,text/csv" required></label>
    <button class="quiet-button">Import students</button>
    <p role="status"></p></form>`;
  host.append(section);
  const form = section.querySelector('form');
  const status = form.querySelector('[role="status"]');
  const button = form.querySelector('button');
  form.onsubmit = async event => {
    event.preventDefault();
    const file = form.elements.csv.files[0];
    if (!file || file.size > 12000) { status.textContent = 'Choose a CSV file smaller than 12 KB.'; return; }
    button.disabled = true;
    status.textContent = '';
    try {
      const result = await api('/api/portal/students/import', { csv: await file.text() });
      form.reset();
      status.textContent = `Imported ${result.imported} student records.`;
      await refresh();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
}

function mountOperations(host, admin, section, upiEnabled) {
  const shell = document.createElement('section');
  shell.className = 'module-card';
  shell.innerHTML = `<div class="operation-content"><p class="empty-state">Loading ${section.toLowerCase()}…</p></div>
    <div class="notice" role="status"></div>`;
  host.append(shell);
  const content = shell.querySelector('.operation-content');
  const notice = shell.querySelector('.notice');
  const money = workspaceMoney;
  const shortDate = workspaceDate;
  const statuses = {
    present: 'Present', absent: 'Absent', on_leave: 'On leave', available: 'Available',
    limited: 'Limited', unavailable: 'Unavailable', pending: 'Pending', approved: 'Approved', declined: 'Declined'
  };
  let version = 0;
  const list = (rows, render, empty) => rows.length ? `<div class="operation-list">${rows.map(render).join('')}</div>` : `<p class="empty-state">${empty}</p>`;
  const options = values => values.map(value => `<option value="${value}">${statuses[value]}</option>`).join('');
  const row = (title, subtitle, status) => `<div class="operation-row"><div><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></div><span class="status-dot">${esc(status)}</span></div>`;
  const studentSelect = students => `<label>Student<select name="student_id" required><option value="">Choose a student</option>${students.map(student =>
    `<option value="${esc(student.id)}">${esc(student.full_name)} · ${esc(student.student_code)}</option>`).join('')}</select></label>`;
  const submit = text => `<button class="primary">${text}</button>`;

  function admissions(data) {
    return list(data.admissions, request => `<details><summary><strong>${esc(request.full_name)}</strong> · ${statuses[request.status]}</summary>
      <p>${esc(request.phone)} · ${shortDate(request.created_at)}</p>
      ${request.note ? `<p class="request-description">${esc(request.note)}</p>` : ''}
      ${request.status === 'pending' ? `<form data-operation="admissions/decision">
        <input name="id" type="hidden" value="${esc(request.id)}">
        <label>Student ID<input name="student_code" minlength="2" maxlength="64" required></label>
        <label>Room (optional)<input name="room_label" maxlength="100"></label>
        <div class="operation-actions"><button class="primary" name="status" value="approved">Approve</button>
          <button class="quiet-button" name="status" value="declined" formnovalidate>Decline</button></div>
      </form>` : ''}
    </details>`, 'No applications yet.');
  }

  function attendance(data) {
    return `${admin ? `<form data-operation="attendance"><h2>Mark attendance</h2>${studentSelect(data.students)}
      <label>Date<input name="day" type="date" required></label>
      <label>Status<select name="status">${options(['present','absent','on_leave'])}</select></label>${submit('Save attendance')}</form>` : ''}
      ${list(data.attendance, record => row(admin ? record.full_name : shortDate(record.day),
        admin ? shortDate(record.day) : record.student_code, statuses[record.status]), 'No attendance records yet.')}`;
  }

  function fees(data) {
    return `${admin ? `<form data-operation="fees"><h2>Post a fee</h2>${studentSelect(data.students)}
      <label>Fee description<input name="title" placeholder="e.g. January hostel fee" maxlength="100" required></label>
      <label>Amount (₹)<input name="amount" inputmode="decimal" required></label>
      <label>Due date<input name="due_on" type="date" required></label>${submit('Add fee')}</form>` : ''}
      ${list(data.fees, fee => `<details><summary><strong>${esc(fee.title)}</strong> · ${money.format(fee.amount_paise / 100)} · ${fee.paid_at ? 'Paid' : 'Due'}</summary>
        ${admin ? `<p>${esc(fee.full_name)} · ${esc(fee.student_code)}</p>` : ''}
        <p>Due ${shortDate(fee.due_on)}</p>
        ${fee.paid_at ? `<p>Paid ${shortDate(fee.paid_at)} · Reference ${esc(fee.receipt_ref)}</p>` : admin ? `<form data-operation="fees/payment">
          <input type="hidden" name="id" value="${esc(fee.id)}"><label>Receipt or bank reference<input name="reference" maxlength="100" required></label>
          ${submit('Record payment received')}</form>` : ''}
        ${!fee.paid_at && upiEnabled ? `<div class="upi-payment" data-fee-id="${esc(fee.id)}">
          <div class="operation-actions">
            ${admin ? '' : '<button class="primary" type="button" data-upi="create">Pay by UPI QR</button>'}
            <button class="quiet-button" type="button" data-upi="status">Check online payment</button>
          </div><p class="request-description" role="status"></p><div class="upi-link"></div>
        </div>` : ''}
      </details>`, 'No fees posted yet.')}`;
  }

  function facilities(data) {
    return `${admin ? `<form data-operation="facilities"><h2>Update a facility</h2>
      <label>Facility name<input name="name" placeholder="e.g. Drinking water" maxlength="100" required></label>
      <label>Status<select name="status">${options(['available','limited','unavailable'])}</select></label>
      <label>Note (optional)<textarea name="note" maxlength="600" rows="2"></textarea></label>
      ${submit('Save facility update')}</form>` : ''}
      ${list(data.facilities, facility => `<details><summary><strong>${esc(facility.name)}</strong> · ${statuses[facility.status]}</summary>
        <p>Last checked ${shortDate(facility.checked_at)}</p>
        ${facility.note ? `<p class="request-description">${esc(facility.note)}</p>` : ''}
      </details>`, 'No facility updates yet.')}`;
  }

  const render = { Admissions: admissions, Attendance: attendance, Fees: fees, Facilities: facilities };
  async function refresh() {
    const current = ++version;
    try {
      const data = await api('/api/portal/operations');
      if (version === current) content.innerHTML = render[section](data);
    } catch (error) {
      if (version === current) content.innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
    }
  }
  content.addEventListener('click', async event => {
    const button = event.target.closest('[data-upi]');
    if (!button) return;
    const payment = button.closest('[data-fee-id]');
    const status = payment.querySelector('[role="status"]');
    const link = payment.querySelector('.upi-link');
    button.disabled = true;
    status.textContent = 'Checking…';
    try {
      const endpoint = button.dataset.upi === 'create' ? '/api/portal/payments/upi' : '/api/portal/payments/upi/status';
      const result = await api(endpoint, { id: payment.dataset.feeId });
      link.replaceChildren();
      if (result.status === 'paid') {
        await refresh();
        notice.className = 'notice success';
        notice.textContent = 'Payment confirmed.';
      } else if (result.status === 'active' && !admin) {
        const qr = document.createElement('a');
        qr.href = result.image_url;
        qr.target = '_blank';
        qr.rel = 'noopener noreferrer';
        qr.textContent = 'Open payment QR';
        link.append(qr);
        status.textContent = 'Scan the QR in your UPI app, then check the payment status here.';
      } else {
        status.textContent = {
          active: 'The QR is still active.',
          confirming: 'Waiting for payment confirmation. Check again before sending another payment.',
          expired: 'The QR closed without a payment.',
          unpaid: 'No online payment recorded.',
          review: 'The payment request needs review. Contact your hostel before paying.'
        }[result.status] || 'Payment status unavailable.';
      }
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
  content.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target, button = event.submitter;
    const body = Object.fromEntries(new FormData(form, button ?? undefined));
    const submittedVersion = version;
    if (button) button.disabled = true;
    notice.textContent = '';
    try {
      const result = await api(`/api/portal/${form.dataset.operation}`, body);
      if (version !== submittedVersion) return;
      notice.className = 'notice success';
      notice.textContent = result.student_code ? `Approved. Share student ID ${result.student_code} with the applicant.` : 'Saved.';
      await refresh();
    } catch (error) {
      if (version === submittedVersion) {
        notice.className = 'notice error';
        notice.textContent = error.message;
      }
    } finally {
      if (button) button.disabled = false;
    }
  });
  return refresh;
}

function mountSupport(host, admin) {
  const section = document.createElement('section');
  section.className = 'module-card support-card';
  section.innerHTML = `<h2>${admin ? 'Student requests' : 'Contact the hostel team'}</h2>
    ${admin ? '' : `<form id="new-request">
      <label>Subject<input name="subject" maxlength="100" required></label>
      <label>What happened?<textarea name="description" maxlength="2000" rows="3" required></textarea></label>
      <button class="primary">Send request <span>→</span></button>
    </form>`}
    <p id="support-status" role="status"></p>
    <div class="support-list"></div>`;
  host.append(section);
  const status = section.querySelector('#support-status');
  const list = section.querySelector('.support-list');
  const states = supportStates;

  async function load() {
    const { requests } = await api('/api/portal/support');
    list.innerHTML = requests.length ? requests.map(request => `<details>
      <summary><strong>${esc(request.subject)}</strong><span class="status-dot">${states[request.status]}</span></summary>
      ${admin ? `<p>${esc(request.student_name)}</p>` : ''}
      <p class="request-description">${esc(request.description)}</p>
      ${admin ? `<form data-request="${esc(request.id)}">
        <label>Status<select name="status">${Object.entries(states).map(([key, label]) => `<option value="${key}"${request.status === key ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <label>Note for student<textarea name="resolution" maxlength="1000" rows="2">${esc(request.resolution)}</textarea></label>
        <button class="primary">Save update</button>
      </form>` : request.resolution ? `<p><strong>Hostel response</strong></p><p class="request-description">${esc(request.resolution)}</p>` : ''}
    </details>`).join('') : '<p>No support requests yet.</p>';
  }

  section.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button');
    const body = Object.fromEntries(new FormData(form));
    button.disabled = true;
    status.textContent = '';
    try {
      if (admin) await api('/api/portal/support/update', { ...body, id: form.dataset.request });
      else { await api('/api/portal/support', body); form.reset(); }
      status.textContent = admin ? 'Update saved.' : 'Request sent to your hostel team.';
      await load();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  return () => load().catch(error => { status.textContent = error.message; });
}

async function init() {
  try { const result = await api('/api/portal/bootstrap'); csrf = result.csrf; result.authenticated && result.profile ? await renderDashboard(result) : renderWelcome(); }
  catch { renderWelcome(); }
}
init();
