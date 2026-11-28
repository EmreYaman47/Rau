const screen = document.querySelector('#screen');
const dialog = document.querySelector('#editor');
const form = document.querySelector('#editor-form');
const fields = document.querySelector('#fields');
const errorBox = document.querySelector('#form-error');
const save = document.querySelector('#save-button');
const toast = document.querySelector('#toast');

const filters = { query: '', category: '', sort: 'title', member: '' };
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const statusLabels = { active: 'On loan', overdue: 'Overdue', returned: 'Returned' };
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
let library;
let editor;
let saving = false;
let toastTimer;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function showDate(value) {
  if (!value) return '—';
  return dateFormat.format(new Date(`${value}T12:00:00`));
}

function route() {
  const [page, section, record] = (location.hash.slice(1) || 'catalog').split('/');
  return { page, section, id: Number(section), record: Number(record) };
}

function go(path) {
  if (location.hash === `#${path}`) render();
  else location.hash = path;
}

async function api(path, method = 'GET', data) {
  const options = { method };
  if (data !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(`/api/${path}`, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'Something went wrong.');
    error.field = result.field;
    throw error;
  }
  return result;
}

function notify(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = window.setTimeout(() => { toast.textContent = ''; }, 4200);
}

function button(label, action, { id, style = '', disabled = false } = {}) {
  return `<button type="button" class="button ${style}" data-action="${action}"${id ? ` data-id="${id}"` : ''}${disabled ? ' disabled' : ''}>${label}</button>`;
}

function heading(title, subtitle, action = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}

function empty(title, description) {
  return `<div class="empty"><h3>${title}</h3><p>${description}</p></div>`;
}

function search(label, key, value, placeholder) {
  return `<label class="search"><span class="sr-only">${label}</span><span class="search-icon" aria-hidden="true">⌕</span>
    <input type="search" id="${key}" value="${escapeHtml(value)}" placeholder="${placeholder}" autocomplete="off">
  </label>`;
}

function option(value, label, selected) {
  return `<option value="${escapeHtml(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escapeHtml(label)}</option>`;
}

function cover(book) {
  const fallback = `<span class="cover-fallback" aria-hidden="true"${book.cover ? ' hidden' : ''}>
    ${escapeHtml(book.title)}<small>${escapeHtml(book.author)}</small></span>`;
  const image = book.cover ? `<img src="/covers/${book.cover}.jpg" alt="" decoding="async">` : '';
  return `<div class="cover-stage ${book.tone}">${image}${fallback}</div>`;
}

function stockTag(book) {
  if (!book.available) return '<span class="tag unavailable">On loan</span>';
  return `<span class="tag available">${book.available} available</span>`;
}

function totals() {
  return {
    books: library.books.length,
    copies: library.books.reduce((sum, book) => sum + book.available, 0),
    active: library.loans.filter((loan) => loan.status !== 'returned').length,
    overdue: library.loans.filter((loan) => loan.status === 'overdue').length,
  };
}

function stat(label, value, icon, path, alert = false) {
  return `<a class="stat${alert ? ' alert' : ''}" href="#${path}">
    <div><span class="stat-label">${label}</span><strong class="stat-value">${value}</strong></div>
    <span class="stat-icon" aria-hidden="true">${icon}</span>
  </a>`;
}

function catalog() {
  const count = totals();
  const available = route().section === 'available';
  return `
    ${heading('Library catalog', 'Find a title and see which copies are ready to lend.', button('+ Add book', 'add-book'))}
    <div class="stats" aria-label="Library overview">
      ${stat('Book titles', count.books, '▤', 'catalog')}
      ${stat('Available copies', count.copies, '✓', 'catalog/available')}
      ${stat('On loan', count.active, '⇄', 'loans')}
      ${stat('Overdue', count.overdue, '◷', 'loans/overdue', true)}
    </div>
    <section aria-labelledby="collection-title">
      <div class="section-heading"><h2 id="collection-title">Collection</h2><span id="book-count" class="result-count" aria-live="polite"></span></div>
      <div class="toolbar">
        ${search('Search books', 'book-search', filters.query, 'Search by title, author or ISBN')}
        <select id="category" aria-label="Filter by category">
          ${option('', 'All categories', filters.category)}
          ${library.categories.map((name) => option(name, name, filters.category)).join('')}
        </select>
        <select id="availability" aria-label="Filter by availability">
          ${option('all', 'All availability', available ? 'available' : 'all')}
          ${option('available', 'Available only', available ? 'available' : 'all')}
        </select>
        <select id="sort" aria-label="Sort books">
          ${option('title', 'Title A–Z', filters.sort)}
          ${option('author', 'Author A–Z', filters.sort)}
          ${option('stock', 'Most available', filters.sort)}
        </select>
      </div>
      <div class="book-grid" id="book-grid"></div>
    </section>`;
}

function renderBooks() {
  const query = filters.query.trim().toLowerCase();
  const available = route().section === 'available';
  const books = library.books.filter((book) => {
    const matches = `${book.title} ${book.author} ${book.isbn || ''}`.toLowerCase().includes(query);
    return matches
      && (!filters.category || book.category === filters.category)
      && (!available || book.available > 0);
  });
  if (filters.sort === 'author') books.sort((a, b) => a.author.localeCompare(b.author));
  if (filters.sort === 'stock') books.sort((a, b) => b.available - a.available);
  document.querySelector('#book-count').textContent = `${books.length} of ${library.books.length} titles`;
  document.querySelector('#book-grid').innerHTML = books.length ? books.map((book) => `
    <a class="book-card" href="#book/${book.id}">
      ${cover(book)}
      <div class="card-copy">
        <h3 class="card-title">${escapeHtml(book.title)}</h3>
        <p class="card-author">${escapeHtml(book.author)}</p>
        <div class="card-footer"><span class="tag">${escapeHtml(book.category)}</span>${stockTag(book)}</div>
      </div>
    </a>`).join('') : empty('No matching books', 'Try another search or clear a filter.');
}

function loansTable(loans, showBook = true) {
  if (!loans.length) return empty('No loans here', 'Loans matching this view will appear here.');
  return `<div class="panel table-panel" tabindex="0" role="region" aria-label="Loan records">
    <table><thead><tr>
      ${showBook ? '<th scope="col">Book</th>' : ''}<th scope="col">Member</th>
      <th scope="col">Checked out</th><th scope="col">Due date</th>
      <th scope="col">Status</th><th scope="col"><span class="sr-only">Action</span></th>
    </tr></thead><tbody>
    ${loans.map((loan) => `<tr>
      ${showBook ? `<td><a href="#book/${loan.book_id}">${escapeHtml(loan.book_title)}</a><span class="table-secondary">${escapeHtml(loan.book_author)}</span></td>` : ''}
      <td data-label="Member">${escapeHtml(loan.member_name)}</td>
      <td class="date-cell" data-label="Checked out">${showDate(loan.checked_out_on)}</td>
      <td class="date-cell${loan.status === 'overdue' ? ' date-red' : ''}" data-label="Due date">${showDate(loan.due_date)}</td>
      <td data-label="Status"><span class="tag ${loan.status}">${statusLabels[loan.status]}</span>
        ${loan.returned_on ? `<span class="table-secondary">${showDate(loan.returned_on)}</span>` : ''}</td>
      <td class="row-actions">${loan.returned_on ? '' : button('Return', 'return-loan', { id: loan.id, style: 'small' })}</td>
    </tr>`).join('')}
    </tbody></table></div>`;
}

function loanScreen(section, memberId) {
  const member = section === 'member' ? library.members.find((row) => row.id === memberId) : null;
  const filter = ['overdue', 'history'].includes(section) ? section : 'active';
  let loans = library.loans;
  if (member) loans = loans.filter((loan) => loan.member_id === member.id);
  else if (filter === 'active') loans = loans.filter((loan) => loan.status !== 'returned');
  else if (filter === 'overdue') loans = loans.filter((loan) => loan.status === 'overdue');
  else loans = loans.filter((loan) => loan.status === 'returned');
  const tabs = [
    ['active', 'Active', 'loans'], ['overdue', 'Overdue', 'loans/overdue'], ['history', 'Returned', 'loans/history'],
  ];
  return `
    ${heading('Loans', member ? `Loan history for ${escapeHtml(member.name)}.` : 'Track due dates and check books back in.')}
    <nav class="loan-tabs" aria-label="Loan status">
      ${tabs.map(([key, label, path]) => `<a href="#${path}"${!member && key === filter ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
    </nav>
    ${loansTable(loans)}`;
}

function memberScreen() {
  return `
    ${heading('Members', 'Manage library members and see what they have borrowed.', button('+ Add member', 'add-member'))}
    <div class="toolbar">${search('Search members', 'member-search', filters.member, 'Search by name or email')}</div>
    <div id="members-list"></div>`;
}

function renderMembers() {
  const query = filters.member.trim().toLowerCase();
  const members = library.members.filter((member) => `${member.name} ${member.email}`.toLowerCase().includes(query));
  document.querySelector('#members-list').innerHTML = members.length ? `
    <div class="panel table-panel" tabindex="0" role="region" aria-label="Member records">
      <table><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Joined</th>
      <th scope="col">Active loans</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
      <tbody>${members.map((member) => `<tr>
        <td><span class="member-name"><span class="avatar" aria-hidden="true">${escapeHtml(member.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</span>
        <a href="#loans/member/${member.id}">${escapeHtml(member.name)}</a></span></td>
        <td data-label="Email">${escapeHtml(member.email)}</td><td class="date-cell" data-label="Joined">${showDate(member.joined_on)}</td>
        <td data-label="Active loans">${member.active}</td><td class="row-actions">${button('Edit', 'edit-member', { id: member.id, style: 'small' })}</td>
      </tr>`).join('')}</tbody></table></div>` : empty('No matching members', 'Try a different name or email.');
}

function bookScreen(book) {
  if (!book) return heading('Book not found', 'Open the catalog to choose another book.', '<a class="button" href="#catalog">Back to catalog</a>');
  const history = library.loans.filter((loan) => loan.book_id === book.id);
  return `
    <a class="back-link" href="#catalog">← Back to catalog</a>
    <article class="panel detail">
      ${cover(book)}
      <div>
        <span class="tag">${escapeHtml(book.category)}</span>
        <h1 class="detail-title">${escapeHtml(book.title)}</h1>
        <p class="byline">${escapeHtml(book.author)}</p>
        ${book.description ? `<p class="description">${escapeHtml(book.description)}</p>` : ''}
        <dl class="book-meta">
          <div><dt>Available copies</dt><dd>${book.available} of ${book.copies}</dd></div>
          ${book.isbn ? `<div><dt>ISBN</dt><dd>${escapeHtml(book.isbn)}</dd></div>` : ''}
        </dl>
        <div class="detail-actions">
          ${button(book.available ? 'Check out book' : 'All copies on loan', 'new-loan', { id: book.id, style: 'primary', disabled: !book.available })}
          ${button('Edit book', 'edit-book', { id: book.id })}
        </div>
      </div>
    </article>
    <section class="section" aria-labelledby="history-title">
      <div class="section-heading"><h2 id="history-title">Loan history</h2></div>
      ${loansTable(history, false)}
    </section>`;
}

function render() {
  if (!library) return;
  const { page, section, id, record } = route();
  const book = page === 'book' ? library.books.find((row) => row.id === id) : null;
  let nav = 'catalog';
  let content;
  let title;
  if (page === 'members') {
    nav = 'members';
    title = 'Members';
    content = memberScreen();
  } else if (page === 'loans') {
    nav = section === 'overdue' ? 'overdue' : 'loans';
    title = section === 'overdue' ? 'Overdue loans' : 'Loans';
    content = loanScreen(section, record);
  } else if (page === 'book') {
    title = book?.title ?? 'Book details';
    content = bookScreen(book);
  } else {
    title = 'Catalog';
    content = catalog();
  }
  document.title = `${title} · Campus Library`;
  document.querySelector('#location').textContent = title;
  const overdue = totals().overdue;
  const navCount = document.querySelector('#overdue-count');
  navCount.textContent = String(overdue);
  navCount.hidden = !overdue;
  for (const link of document.querySelectorAll('.navigation a')) {
    if (link.dataset.page === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  screen.innerHTML = content;
  if (nav === 'members') renderMembers();
  if (nav === 'catalog' && page !== 'book') renderBooks();
}

function input(name, label, value = '', attributes = '', wide = false) {
  return `<div class="field${wide ? ' wide' : ''}"><label for="field-${name}">${label}</label>
    <input id="field-${name}" name="${name}" value="${escapeHtml(value)}" ${attributes}></div>`;
}

function select(name, label, options) {
  return `<div class="field"><label for="field-${name}">${label}</label>
    <select id="field-${name}" name="${name}" required>${options}</select></div>`;
}

function openEditor(config, markup) {
  editor = config;
  document.querySelector('#dialog-title').textContent = config.title;
  save.textContent = config.submit;
  fields.innerHTML = markup;
  errorBox.hidden = true;
  dialog.showModal();
  const first = fields.querySelector('input, select, textarea');
  if (first) first.focus();
}

function bookEditor(book) {
  openEditor({
    title: book ? 'Edit book' : 'Add book',
    submit: 'Save book', path: book ? `books/${book.id}` : 'books',
    method: book ? 'PUT' : 'POST', notice: book ? 'Book updated.' : 'Book added to the catalog.',
    next: ({ id }) => `book/${id}`,
  }, `<div class="fields-grid">
    ${input('title', 'Title', book?.title, 'required maxlength="120"', true)}
    ${input('author', 'Author', book?.author, 'required maxlength="100"', true)}
    ${select('category', 'Category', library.categories.map((item) => option(item, item, book?.category)).join(''))}
    ${input('copies', 'Total copies', book?.copies ?? 1, 'type="number" required min="1" max="50" step="1"')}
    ${input('isbn', 'ISBN (optional)', book?.isbn, 'maxlength="24"', true)}
    <div class="field wide"><label for="field-description">Description (optional)</label>
    <textarea id="field-description" name="description" maxlength="600">${escapeHtml(book?.description)}</textarea></div>
  </div>`);
}

function memberEditor(member) {
  openEditor({
    title: member ? 'Edit member' : 'Add member', submit: 'Save member',
    path: member ? `members/${member.id}` : 'members',
    method: member ? 'PUT' : 'POST', notice: member ? 'Member updated.' : 'Member registered.',
  }, `
    ${input('name', 'Full name', member?.name, 'required maxlength="90" autocomplete="name"')}
    ${input('email', 'Email', member?.email, 'required type="email" maxlength="160" autocomplete="email"')}
  `);
}

function loanEditor(bookId) {
  const books = library.books.filter((book) => book.available > 0);
  if (!books.length) return notify('There are no books available to lend.');
  if (!library.members.length) return notify('Add a member before making a loan.');
  const choices = [option('', 'Choose a book', bookId || ''),
    ...books.map((book) => option(book.id, `${book.title} (${book.available} available)`, bookId))];
  const members = [option('', 'Choose a member', ''),
    ...library.members.map((member) => option(member.id, `${member.name} · ${member.email}`))];
  openEditor({
    title: 'New loan', submit: 'Check out', path: 'loans', method: 'POST', notice: 'Book checked out.',
    next: () => route().page === 'book' ? location.hash.slice(1) : 'loans',
  }, `
    ${select('bookId', 'Book', choices.join(''))}
    ${select('memberId', 'Member', members.join(''))}
    ${input('dueDate', 'Due date', library.defaultDue, `type="date" required min="${library.today}"`)}
  `);
}

function returnEditor(loan) {
  openEditor({
    title: 'Return book', submit: 'Confirm return', path: `loans/${loan.id}/return`,
    method: 'PATCH', notice: 'Book returned. A copy is available again.',
  }, `<p class="confirm-copy">Mark <strong>${escapeHtml(loan.book_title)}</strong> as returned by
    <strong>${escapeHtml(loan.member_name)}</strong>?</p>`);
}

async function refresh() {
  library = await api('library');
  render();
}

async function load() {
  try {
    await refresh();
  } catch {
    screen.innerHTML = `${heading('Library unavailable', 'The library server could not be reached.', button('Retry', 'retry'))}`;
  }
}

document.addEventListener('click', (event) => {
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const { action, id } = control.dataset;
  if (action === 'retry') return void load();
  if (action === 'close-dialog' && !saving) return dialog.close();
  if (!library) return;
  const number = Number(id);
  if (action === 'new-loan') loanEditor(number);
  if (action === 'add-book') bookEditor();
  if (action === 'edit-book') bookEditor(library.books.find((row) => row.id === number));
  if (action === 'add-member') memberEditor();
  if (action === 'edit-member') memberEditor(library.members.find((row) => row.id === number));
  if (action === 'return-loan') returnEditor(library.loans.find((row) => row.id === number));
});

screen.addEventListener('input', ({ target }) => {
  if (target.id === 'book-search') {
    filters.query = target.value;
    renderBooks();
  } else if (target.id === 'member-search') {
    filters.member = target.value;
    renderMembers();
  }
});

screen.addEventListener('change', ({ target }) => {
  if (target.id === 'category') filters.category = target.value;
  else if (target.id === 'sort') filters.sort = target.value;
  else if (target.id === 'availability') {
    history.replaceState(null, '', target.value === 'available' ? '#catalog/available' : '#catalog');
  } else return;
  renderBooks();
});

screen.addEventListener('error', ({ target }) => {
  if (target.tagName === 'IMG' && target.nextElementSibling) {
    target.hidden = true;
    target.nextElementSibling.hidden = false;
  }
}, true);

dialog.addEventListener('cancel', (event) => {
  if (saving) event.preventDefault();
});

form.addEventListener('input', ({ target }) => {
  target.removeAttribute('aria-invalid');
  errorBox.hidden = true;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving || !editor) return;
  const config = editor;
  saving = true;
  const controls = [...dialog.querySelectorAll('button')];
  for (const control of controls) control.disabled = true;
  errorBox.hidden = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    const result = await api(config.path, config.method, data);
    dialog.close();
    try {
      await refresh();
      if (config.next) go(config.next(result));
      notify(config.notice);
    } catch {
      notify('Saved. Reload the page to see the update.');
    }
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
    const invalid = form.elements.namedItem(error.field || '');
    if (invalid) {
      invalid.setAttribute('aria-invalid', 'true');
      invalid.focus();
    }
  } finally {
    for (const control of controls) control.disabled = false;
    saving = false;
  }
});

window.addEventListener('hashchange', () => {
  render();
  screen.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

load();
