import express from 'express';
import { fileURLToPath } from 'node:url';
import {
  categories, checkOutBook, day, insertBook, insertMember, LibraryError,
  librarySnapshot, returnLoan, updateBook, updateMember,
} from './db.js';

const publicFolder = fileURLToPath(new URL('./public', import.meta.url));
const statuses = { invalid: 400, not_found: 404, conflict: 409 };

function id(value, field = 'id') {
  const number = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(number) || number < 1) {
    throw new LibraryError('Choose a valid record.', 'invalid', field);
  }
  return number;
}

function text(body, field, label, size, required = true) {
  const value = typeof body?.[field] === 'string' ? body[field].trim() : '';
  if (required && !value) throw new LibraryError(`Enter ${label}.`, 'invalid', field);
  if (value.length > size) throw new LibraryError(`${label} can be up to ${size} characters.`, 'invalid', field);
  return value;
}

function readBook(body) {
  const title = text(body, 'title', 'a book title', 120);
  const author = text(body, 'author', 'an author', 100);
  const category = text(body, 'category', 'a category', 40);
  if (!categories.includes(category)) throw new LibraryError('Choose a category.', 'invalid', 'category');
  const description = text(body, 'description', 'Description', 600, false);
  const isbn = text(body, 'isbn', 'ISBN', 24, false).replace(/[\s-]/g, '').toUpperCase() || null;
  if (isbn && !/^(\d{9}[\dX]|\d{13})$/.test(isbn)) {
    throw new LibraryError('Use a 10- or 13-character ISBN.', 'invalid', 'isbn');
  }
  const copiesText = String(body?.copies ?? '').trim();
  const copies = Number(copiesText);
  if (!/^\d+$/.test(copiesText) || copies < 1 || copies > 50) {
    throw new LibraryError('Enter a whole number of copies from 1 to 50.', 'invalid', 'copies');
  }
  return { title, author, category, description, isbn, copies };
}

function readMember(body) {
  const name = text(body, 'name', 'a full name', 90);
  const email = text(body, 'email', 'an email address', 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new LibraryError('Enter a valid email address.', 'invalid', 'email');
  }
  return { name, email };
}

function readLoan(body) {
  const bookId = id(body?.bookId, 'bookId');
  const memberId = id(body?.memberId, 'memberId');
  const dueDate = text(body, 'dueDate', 'a due date', 10);
  const checkoutDay = day();
  const date = new Date(`${dueDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(date.getTime())
      || date.toISOString().slice(0, 10) !== dueDate || dueDate < checkoutDay) {
    throw new LibraryError('Choose today or a later date.', 'invalid', 'dueDate');
  }
  return { bookId, memberId, checkoutDay, dueDate };
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '16kb' }));

  app.get('/api/library', (_request, response) => response.json(librarySnapshot(db)));

  app.post('/api/books', (request, response) => {
    response.status(201).json({ id: insertBook(db, readBook(request.body)) });
  });

  app.put('/api/books/:id', (request, response) => {
    const bookId = id(request.params.id);
    updateBook(db, bookId, readBook(request.body));
    response.json({ id: bookId });
  });

  app.post('/api/members', (request, response) => {
    response.status(201).json({ id: insertMember(db, readMember(request.body)) });
  });

  app.put('/api/members/:id', (request, response) => {
    const memberId = id(request.params.id);
    updateMember(db, memberId, readMember(request.body));
    response.json({ id: memberId });
  });

  app.post('/api/loans', (request, response) => {
    response.status(201).json({ id: checkOutBook(db, readLoan(request.body)) });
  });

  app.patch('/api/loans/:id/return', (request, response) => {
    const loanId = id(request.params.id);
    returnLoan(db, loanId);
    response.json({ id: loanId });
  });

  app.use('/api', (_request, response) => response.status(404).json({ error: 'This route does not exist.' }));
  app.use(express.static(publicFolder));
  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof LibraryError) {
      return response.status(statuses[error.code]).json({ error: error.message, field: error.field });
    }
    if (error.status === 400 || error.status === 413) {
      return response.status(error.status).json({ error: 'The submitted data could not be accepted.' });
    }
    console.error(`${request.method} ${request.path}`, error);
    response.status(500).json({ error: 'Something went wrong. Try again.' });
  });

  return app;
}
