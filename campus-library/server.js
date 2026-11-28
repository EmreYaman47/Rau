import express from 'express';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories, day, librarySnapshot, openLibrary, transaction } from './db.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const databaseFile = process.env.CAMPUS_LIBRARY_DB || join(root, 'data', 'library.sqlite');
const db = openLibrary(databaseFile === ':memory:' ? databaseFile : resolve(databaseFile));
const app = express();
app.disable('x-powered-by');
app.use('/api', express.json({ limit: '16kb' }));
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

class InputError extends Error {
  constructor(message, status = 400, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function id(value, field = 'id') {
  const number = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(number) || number < 1) {
    throw new InputError('Choose a valid record.', 400, field);
  }
  return number;
}

function text(body, field, label, size, required = true) {
  const value = typeof body?.[field] === 'string' ? body[field].trim() : '';
  if (required && !value) throw new InputError(`Enter ${label}.`, 400, field);
  if (value.length > size) throw new InputError(`${label} can be up to ${size} characters.`, 400, field);
  return value;
}

function readBook(body) {
  const title = text(body, 'title', 'a book title', 120);
  const author = text(body, 'author', 'an author', 100);
  const category = text(body, 'category', 'a category', 40);
  if (!categories.includes(category)) throw new InputError('Choose a category.', 400, 'category');
  const description = text(body, 'description', 'Description', 600, false);
  const isbn = text(body, 'isbn', 'ISBN', 24, false).replace(/[\s-]/g, '').toUpperCase() || null;
  if (isbn && !/^(\d{9}[\dX]|\d{13})$/.test(isbn)) {
    throw new InputError('Use a 10- or 13-character ISBN.', 400, 'isbn');
  }
  const copies = id(body?.copies, 'copies');
  if (copies > 50) throw new InputError('Enter between 1 and 50 copies.', 400, 'copies');
  return { title, author, category, description, isbn, copies };
}

function readMember(body) {
  const name = text(body, 'name', 'a full name', 90);
  const email = text(body, 'email', 'an email address', 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new InputError('Enter a valid email address.', 400, 'email');
  }
  return { name, email };
}

function getRecord(table, key, description) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(key);
  if (!row) throw new InputError(`${description} could not be found.`, 404);
  return row;
}

function activeCopies(bookId) {
  return db.prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_on IS NULL')
    .get(bookId).count;
}

app.get('/api/library', (_request, response) => response.json(librarySnapshot(db)));

app.post('/api/books', (request, response) => {
  const book = readBook(request.body);
  const result = db.prepare(`
    INSERT INTO books (title, author, isbn, category, copies, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(book.title, book.author, book.isbn, book.category, book.copies, book.description);
  response.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.put('/api/books/:id', (request, response) => {
  const bookId = id(request.params.id);
  const book = readBook(request.body);
  transaction(db, () => {
    getRecord('books', bookId, 'This book');
    const checkedOut = activeCopies(bookId);
    if (book.copies < checkedOut) {
      throw new InputError(`At least ${checkedOut} copies are currently on loan.`, 409, 'copies');
    }
    db.prepare(`
      UPDATE books SET title = ?, author = ?, isbn = ?, category = ?, copies = ?, description = ?
      WHERE id = ?
    `).run(book.title, book.author, book.isbn, book.category, book.copies, book.description, bookId);
  });
  response.json({ id: bookId });
});

app.post('/api/members', (request, response) => {
  const member = readMember(request.body);
  const result = db.prepare('INSERT INTO members (name, email, joined_on) VALUES (?, ?, ?)')
    .run(member.name, member.email, day());
  response.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.put('/api/members/:id', (request, response) => {
  const memberId = id(request.params.id);
  const { name, email } = readMember(request.body);
  const result = db.prepare('UPDATE members SET name = ?, email = ? WHERE id = ?')
    .run(name, email, memberId);
  if (!result.changes) throw new InputError('This member could not be found.', 404);
  response.json({ id: memberId });
});

app.post('/api/loans', (request, response) => {
  const bookId = id(request.body?.bookId, 'bookId');
  const memberId = id(request.body?.memberId, 'memberId');
  const dueDate = text(request.body, 'dueDate', 'a due date', 10);
  const checkoutDay = day();
  const date = new Date(`${dueDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(date.getTime())
      || date.toISOString().slice(0, 10) !== dueDate || dueDate < checkoutDay) {
    throw new InputError('Choose today or a later date.', 400, 'dueDate');
  }
  const loanId = transaction(db, () => {
    const book = getRecord('books', bookId, 'This book');
    getRecord('members', memberId, 'This member');
    const existing = db.prepare(`
      SELECT id FROM loans WHERE book_id = ? AND member_id = ? AND returned_on IS NULL
    `).get(bookId, memberId);
    if (existing) throw new InputError('This member already has a copy of this book.', 409, 'memberId');
    if (activeCopies(bookId) >= book.copies) {
      throw new InputError('All copies of this book are currently on loan.', 409, 'bookId');
    }
    const result = db.prepare(`
      INSERT INTO loans (book_id, member_id, checked_out_on, due_date) VALUES (?, ?, ?, ?)
    `).run(bookId, memberId, checkoutDay, dueDate);
    return Number(result.lastInsertRowid);
  });
  response.status(201).json({ id: loanId });
});

app.patch('/api/loans/:id/return', (request, response) => {
  const loanId = id(request.params.id);
  const loan = getRecord('loans', loanId, 'This loan');
  if (!loan.returned_on) {
    db.prepare('UPDATE loans SET returned_on = ? WHERE id = ? AND returned_on IS NULL')
      .run(day(), loanId);
  }
  response.json({ id: loanId });
});

app.use('/api', (_request, response) => response.status(404).json({ error: 'This route does not exist.' }));
app.use(express.static(join(root, 'public')));
app.use((error, _request, response, _next) => {
  if (error instanceof InputError) {
    return response.status(error.status).json({ error: error.message, field: error.field });
  }
  if (error.message?.includes('UNIQUE constraint failed: books.isbn')) {
    return response.status(409).json({ error: 'This ISBN is already in the catalog.', field: 'isbn' });
  }
  if (error.message?.includes('UNIQUE constraint failed: members.email')) {
    return response.status(409).json({ error: 'This email is already registered.', field: 'email' });
  }
  if (error.status === 400 || error.status === 413) {
    return response.status(error.status).json({ error: 'The submitted data could not be accepted.' });
  }
  console.error(error);
  response.status(500).json({ error: 'Something went wrong. Try again.' });
});

const port = Number(process.env.CAMPUS_LIBRARY_PORT || 3000);
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`Campus Library is running at http://127.0.0.1:${server.address().port}`);
});
server.on('error', (error) => {
  console.error(error.message);
  db.close();
  process.exitCode = 1;
});
