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
let library;
let editor;
let saving = false;
let toastTimer;

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null && value !== false) {
      node.setAttribute(name, value === true ? '' : String(value));
    }
  }
  for (const child of children) {
    if (child instanceof Node) node.appendChild(child);
    else if (child !== null && child !== undefined) {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

function showDate(value) {
  return value ? dateFormat.format(new Date(`${value}T12:00:00`)) : '—';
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
  const response = await fetch(`/api/${path}`, {
    method,
    headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const isJson = response.headers.get('Content-Type')?.includes('application/json');
  const result = isJson ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(result?.error || `Request failed (${response.status}).`);
    error.field = result?.field;
    throw error;
  }
  if (result === null) throw new Error('The server did not return library data.');
  return result;
}

function notify(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = window.setTimeout(() => { toast.textContent = ''; }, 4200);
}

function button(label, action, { id, style = '', disabled = false } = {}) {
  return element('button', { type: 'button', class: `button ${style}`, 'data-action': action, 'data-id': id, disabled }, label);
}

function link(label, path, attributes = {}) {
  return element('a', { href: `#${path}`, ...attributes }, label);
}

function heading(title, subtitle, action) {
  return element('div', { class: 'page-heading' },
    element('div', {}, element('h1', {}, title), element('p', {}, subtitle)), action);
}

function empty(title, description) {
  return element('div', { class: 'empty' }, element('h3', {}, title), element('p', {}, description));
}

function search(label, id, value, placeholder) {
  return element('label', { class: 'search' },
    element('span', { class: 'sr-only' }, label),
    element('span', { class: 'search-icon', 'aria-hidden': 'true' }, '⌕'),
    element('input', { type: 'search', id, value, placeholder, autocomplete: 'off' }));
}

function options(choices, selected) {
  return choices.map(([value, label]) =>
    element('option', { value, selected: String(value) === String(selected) }, label));
}

function cover(book) {
  const fallback = element('span', { class: 'cover-fallback', 'aria-hidden': 'true', hidden: Boolean(book.cover) },
    book.title, element('small', {}, book.author));
  const image = book.cover ? element('img', { src: `/covers/${encodeURIComponent(book.cover)}.jpg`, alt: '', decoding: 'async' }) : null;
  return element('div', { class: `cover-stage ${book.tone}` }, image, fallback);
}

function tag(label, style = '') {
  return element('span', { class: `tag ${style}` }, label);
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
  return element('a', { class: alert ? 'stat alert' : 'stat', href: `#${path}` },
    element('div', {}, element('span', { class: 'stat-label' }, label),
      element('strong', { class: 'stat-value' }, value)),
    element('span', { class: 'stat-icon', 'aria-hidden': 'true' }, icon));
}

function catalog() {
  const count = totals();
  const selectedAvailability = route().section === 'available' ? 'available' : 'all';
  return element('div', {},
    heading('Library catalog', 'Find a title and see which copies are ready to lend.', button('+ Add book', 'add-book')),
    element('div', { class: 'stats', 'aria-label': 'Library overview' },
      stat('Book titles', count.books, '▤', 'catalog'),
      stat('Available copies', count.copies, '✓', 'catalog/available'),
      stat('On loan', count.active, '⇄', 'loans'),
      stat('Overdue', count.overdue, '◷', 'loans/overdue', true)),
    element('section', { 'aria-labelledby': 'collection-title' },
      element('div', { class: 'section-heading' },
        element('h2', { id: 'collection-title' }, 'Collection'),
        element('span', { id: 'book-count', class: 'result-count', 'aria-live': 'polite' })),
      element('div', { class: 'toolbar' },
        search('Search books', 'book-search', filters.query, 'Search by title, author or ISBN'),
        element('select', { id: 'category', 'aria-label': 'Filter by category' },
          ...options([['', 'All categories'], ...library.categories.map((name) => [name, name])], filters.category)),
        element('select', { id: 'availability', 'aria-label': 'Filter by availability' },
          ...options([['all', 'All availability'], ['available', 'Available only']], selectedAvailability)),
        element('select', { id: 'sort', 'aria-label': 'Sort books' },
          ...options([['title', 'Title A–Z'], ['author', 'Author A–Z'], ['stock', 'Most available']], filters.sort))),
      element('div', { id: 'book-grid', class: 'book-grid' })));
}

function bookCard(book) {
  const stock = book.available ? tag(`${book.available} available`, 'available') : tag('On loan', 'unavailable');
  return element('a', { class: 'book-card', href: `#book/${book.id}` },
    cover(book),
    element('div', { class: 'card-copy' },
      element('h3', { class: 'card-title' }, book.title),
      element('p', { class: 'card-author' }, book.author),
      element('div', { class: 'card-footer' }, tag(book.category), stock)));
}

function renderBooks() {
  const query = filters.query.trim().toLowerCase();
  const available = route().section === 'available';
  const books = library.books.filter((book) => {
    const matches = `${book.title} ${book.author} ${book.isbn ?? ''}`.toLowerCase().includes(query);
    return matches && (!filters.category || book.category === filters.category) && (!available || book.available > 0);
  });
  if (filters.sort === 'author') books.sort((a, b) => a.author.localeCompare(b.author));
  if (filters.sort === 'stock') books.sort((a, b) => b.available - a.available);

  document.querySelector('#book-count').textContent = `${books.length} of ${library.books.length} titles`;
  const cards = books.length ? books.map(bookCard) : [empty('No matching books', 'Try another search or clear a filter.')];
  document.querySelector('#book-grid').replaceChildren(...cards);
}

function table(label, columns, rows) {
  const headers = columns.map((column) => element('th', { scope: 'col' }, column));
  headers.push(element('th', { scope: 'col' }, element('span', { class: 'sr-only' }, 'Action')));
  return element('div', { class: 'panel table-panel', tabindex: '0', role: 'region', 'aria-label': label },
    element('table', {}, element('thead', {}, element('tr', {}, ...headers)), element('tbody', {}, ...rows)));
}

function loansTable(loans, showBook = true) {
  if (!loans.length) return empty('No loans here', 'Loans matching this view will appear here.');
  const columns = ['Member', 'Checked out', 'Due date', 'Status'];
  if (showBook) columns.unshift('Book');
  const rows = loans.map((loan) => {
    const title = showBook ? element('td', {}, link(loan.book_title, `book/${loan.book_id}`),
      element('span', { class: 'table-secondary' }, loan.book_author)) : null;
    const returnedDate = loan.returned_on ? element('span', { class: 'table-secondary' }, showDate(loan.returned_on)) : null;
    const action = loan.returned_on ? null : button('Return', 'return-loan', { id: loan.id, style: 'small' });
    return element('tr', {}, title,
      element('td', { 'data-label': 'Member' }, loan.member_name),
      element('td', { class: 'date-cell', 'data-label': 'Checked out' }, showDate(loan.checked_out_on)),
      element('td', { class: loan.status === 'overdue' ? 'date-cell date-red' : 'date-cell', 'data-label': 'Due date' },
        showDate(loan.due_date)),
      element('td', { 'data-label': 'Status' }, tag(statusLabels[loan.status], loan.status), returnedDate),
      element('td', { class: 'row-actions' }, action));
  });
  return table('Loan records', columns, rows);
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
  return element('div', {},
    heading('Loans', member ? `Loan history for ${member.name}.` : 'Track due dates and check books back in.'),
    element('nav', { class: 'loan-tabs', 'aria-label': 'Loan status' },
      ...tabs.map(([key, label, path]) => link(label, path, { 'aria-current': !member && key === filter ? 'page' : null }))),
    loansTable(loans));
}

function memberScreen() {
  return element('div', {},
    heading('Members', 'Manage library members and see what they have borrowed.', button('+ Add member', 'add-member')),
    element('div', { class: 'toolbar' }, search('Search members', 'member-search', filters.member, 'Search by name or email')),
    element('div', { id: 'members-list' }));
}

function renderMembers() {
  const query = filters.member.trim().toLowerCase();
  const members = library.members.filter((member) => `${member.name} ${member.email}`.toLowerCase().includes(query));
  const rows = members.map((member) => {
    const initials = member.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    return element('tr', {},
      element('td', {}, element('span', { class: 'member-name' },
        element('span', { class: 'avatar', 'aria-hidden': 'true' }, initials), link(member.name, `loans/member/${member.id}`))),
      element('td', { 'data-label': 'Email' }, member.email),
      element('td', { class: 'date-cell', 'data-label': 'Joined' }, showDate(member.joined_on)),
      element('td', { 'data-label': 'Active loans' }, member.active),
      element('td', { class: 'row-actions' }, button('Edit', 'edit-member', { id: member.id, style: 'small' })));
  });
  const result = rows.length ? table('Member records', ['Name', 'Email', 'Joined', 'Active loans'], rows)
    : empty('No matching members', 'Try a different name or email.');
  document.querySelector('#members-list').replaceChildren(result);
}

function bookScreen(book) {
  if (!book) return heading('Book not found', 'Open the catalog to choose another book.',
    link('Back to catalog', 'catalog', { class: 'button' }));
  const history = library.loans.filter((loan) => loan.book_id === book.id);
  const copies = element('div', {}, element('dt', {}, 'Available copies'), element('dd', {}, `${book.available} of ${book.copies}`));
  const isbn = book.isbn ? element('div', {}, element('dt', {}, 'ISBN'), element('dd', {}, book.isbn)) : null;
  const checkout = button(book.available ? 'Check out book' : 'All copies on loan',
    'new-loan', { id: book.id, style: 'primary', disabled: !book.available });
  return element('div', {},
    link('← Back to catalog', 'catalog', { class: 'back-link' }),
    element('article', { class: 'panel detail' }, cover(book),
      element('div', {},
        tag(book.category),
        element('h1', { class: 'detail-title' }, book.title),
        element('p', { class: 'byline' }, book.author),
        book.description ? element('p', { class: 'description' }, book.description) : null,
        element('dl', { class: 'book-meta' }, copies, isbn),
        element('div', { class: 'detail-actions' }, checkout, button('Edit book', 'edit-book', { id: book.id })))),
    element('section', { class: 'section', 'aria-labelledby': 'history-title' },
      element('div', { class: 'section-heading' }, element('h2', { id: 'history-title' }, 'Loan history')),
      loansTable(history, false)));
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
  for (const item of document.querySelectorAll('.navigation a')) {
    if (item.dataset.page === nav) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  screen.replaceChildren(content);
  if (nav === 'members') renderMembers();
  if (nav === 'catalog' && page !== 'book') renderBooks();
}

function field(name, label, control, wide = false) {
  const id = `field-${name}`;
  control.id = id;
  control.name = name;
  return element('div', { class: wide ? 'field wide' : 'field' }, element('label', { for: id }, label), control);
}

function input(name, label, value = '', attributes = {}, wide = false) {
  return field(name, label, element('input', { value, ...attributes }), wide);
}

function select(name, label, choices, selected) {
  return field(name, label, element('select', { required: true }, ...options(choices, selected)));
}

function openEditor(config, ...controls) {
  editor = config;
  document.querySelector('#dialog-title').textContent = config.title;
  save.textContent = config.submit;
  fields.replaceChildren(...controls);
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
  }, element('div', { class: 'fields-grid' },
    input('title', 'Title', book?.title, { required: true, maxlength: 120 }, true),
    input('author', 'Author', book?.author, { required: true, maxlength: 100 }, true),
    select('category', 'Category', library.categories.map((item) => [item, item]), book?.category),
    input('copies', 'Total copies', book?.copies ?? 1, { type: 'number', required: true, min: 1, max: 50, step: 1 }),
    input('isbn', 'ISBN (optional)', book?.isbn, { maxlength: 24 }, true),
    field('description', 'Description (optional)', element('textarea', { maxlength: 600 }, book?.description), true)));
}

function memberEditor(member) {
  openEditor({
    title: member ? 'Edit member' : 'Add member', submit: 'Save member',
    path: member ? `members/${member.id}` : 'members',
    method: member ? 'PUT' : 'POST', notice: member ? 'Member updated.' : 'Member registered.',
  },
  input('name', 'Full name', member?.name, { required: true, maxlength: 90, autocomplete: 'name' }),
  input('email', 'Email', member?.email, { required: true, type: 'email', maxlength: 160, autocomplete: 'email' }));
}

function loanEditor(bookId) {
  const books = library.books.filter((book) => book.available > 0);
  if (!books.length) return notify('There are no books available to lend.');
  if (!library.members.length) return notify('Add a member before making a loan.');
  const choices = [['', 'Choose a book'], ...books.map((book) => [book.id, `${book.title} (${book.available} available)`])];
  const members = [['', 'Choose a member'],
    ...library.members.map((member) => [member.id, `${member.name} · ${member.email}`])];
  openEditor({
    title: 'New loan', submit: 'Check out', path: 'loans', method: 'POST', notice: 'Book checked out.',
    next: () => route().page === 'book' ? location.hash.slice(1) : 'loans',
  },
  select('bookId', 'Book', choices, bookId || ''),
  select('memberId', 'Member', members, ''),
  input('dueDate', 'Due date', library.defaultDue, { type: 'date', required: true, min: library.today }));
}

function returnEditor(loan) {
  openEditor({
    title: 'Return book', submit: 'Confirm return', path: `loans/${loan.id}/return`,
    method: 'PATCH', notice: 'Book returned. A copy is available again.',
  }, element('p', { class: 'confirm-copy' }, 'Mark ', element('strong', {}, loan.book_title),
    ' as returned by ', element('strong', {}, loan.member_name), '?'));
}

async function refresh() {
  library = await api('library');
  render();
}

async function load() {
  try {
    await refresh();
  } catch {
    screen.replaceChildren(heading('Library unavailable', 'The library server could not be reached.', button('Retry', 'retry')));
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
