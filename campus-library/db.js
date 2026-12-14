import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const categories = [
  'Fiction', 'Science Fiction', 'Design', 'Nature', 'Nonfiction',
];

export function day(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const number = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${number}`;
}

const demoBooks = [
  ['Piranesi', 'Susanna Clarke', '9781635575637', 'Fiction', 2, 'A quiet mystery set in a house with endless rooms, marble statues and an ocean that fills its halls.', 'piranesi', 'blue'],
  ['Tomorrow, and Tomorrow, and Tomorrow', 'Gabrielle Zevin', '9780593321201', 'Fiction', 3, 'Three friends build video games while navigating the ups and downs of creative partnership.', 'tomorrow', 'lavender'],
  ['Braiding Sweetgrass', 'Robin Wall Kimmerer', '9781571313560', 'Nature', 2, 'Essays on plants and reciprocity from a botanist and member of the Citizen Potawatomi Nation.', 'sweetgrass', 'green'],
  ['The Design of Everyday Things', 'Don Norman', '9780465050659', 'Design', 2, 'An introduction to designing products people can understand and use with confidence.', 'design', 'orange'],
  ['A Psalm for the Wild-Built', 'Becky Chambers', '9781250236210', 'Fiction', 1, 'A tea monk and a curious robot meet in a gentle story about what people need.', 'psalm', 'green'],
  ['Project Hail Mary', 'Andy Weir', '9780593135204', 'Science Fiction', 3, 'An astronaut wakes up with his memory missing and a problem that puts Earth in danger.', 'hail-mary', 'blue'],
  ['The Creative Act', 'Rick Rubin', '9780593652886', 'Nonfiction', 2, 'Short reflections on attention, practice and making creative work.', 'creative', 'orange'],
  ['The Midnight Library', 'Matt Haig', '9780525559474', 'Fiction', 2, 'A library between life and death lets Nora try the lives that might have been.', 'midnight', 'lavender'],
];

function seed(db) {
  const addBook = db.prepare(`
    INSERT INTO books (title, author, isbn, category, copies, description, cover, tone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const book of demoBooks) addBook.run(...book);

  const addMember = db.prepare('INSERT INTO members (name, email, joined_on) VALUES (?, ?, ?)');
  for (const [name, email, offset] of [
    ['Amelia Reed', 'amelia@example.com', -38], ['Noah Patel', 'noah@example.com', -32],
    ['Maya Santos', 'maya@example.com', -26], ['Leo Martin', 'leo@example.com', -18],
    ['Sofia Kim', 'sofia@example.com', -9],
  ]) addMember.run(name, email, day(offset));

  const addLoan = db.prepare(`
    INSERT INTO loans (book_id, member_id, checked_out_on, due_date, returned_on)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const [book, member, start, due, returned] of [
    [1, 3, -20, -6, null], [5, 2, -16, -2, null], [3, 1, -9, 5, null],
    [6, 4, -5, 9, null], [8, 5, -2, 12, null], [2, 2, -27, -13, -18],
    [4, 3, -23, -9, -8],
  ]) addLoan.run(book, member, day(start), day(due), returned === null ? null : day(returned));
}

export function openLibrary(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      isbn TEXT UNIQUE,
      category TEXT NOT NULL,
      copies INTEGER NOT NULL CHECK (copies BETWEEN 1 AND 50),
      description TEXT NOT NULL DEFAULT '',
      cover TEXT,
      tone TEXT NOT NULL DEFAULT 'green'
    );
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      joined_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY,
      book_id INTEGER NOT NULL REFERENCES books(id),
      member_id INTEGER NOT NULL REFERENCES members(id),
      checked_out_on TEXT NOT NULL,
      due_date TEXT NOT NULL CHECK (due_date >= checked_out_on),
      returned_on TEXT CHECK (returned_on >= checked_out_on)
    );
    CREATE INDEX IF NOT EXISTS loans_by_book ON loans (book_id, returned_on);
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_loan_per_member_and_title
      ON loans (book_id, member_id) WHERE returned_on IS NULL;
  `);
  transaction(db, () => {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version === 0) seed(db);
    if (version < 2) {
      // Keep any copy already added by library staff.
      db.exec(`
        INSERT INTO books (title, author, isbn, category, copies, description, cover, tone)
        SELECT 'The Stars My Destination', 'Alfred Bester', '9780575094192', 'Science Fiction', 1,
          'Stranded in a wrecked spaceship, Gully Foyle sets out to find the crew that left him behind.',
          'stars-my-destination', 'lavender'
        WHERE NOT EXISTS (
          SELECT 1 FROM books WHERE isbn IN ('9780575094192', '0575094192')
            OR (title = 'The Stars My Destination' COLLATE NOCASE AND author = 'Alfred Bester' COLLATE NOCASE)
        );
        PRAGMA user_version = 2;
      `);
    }
  });
  return db;
}

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function librarySnapshot(db) {
  const books = db.prepare(`
    SELECT books.*, copies - COUNT(loans.id) AS available
    FROM books LEFT JOIN loans ON loans.book_id = books.id AND loans.returned_on IS NULL
    GROUP BY books.id ORDER BY title COLLATE NOCASE
  `).all();
  const members = db.prepare(`
    SELECT members.*, COUNT(loans.id) AS active
    FROM members LEFT JOIN loans ON loans.member_id = members.id AND loans.returned_on IS NULL
    GROUP BY members.id ORDER BY name COLLATE NOCASE
  `).all();
  const today = day();
  const loans = db.prepare(`
    SELECT loans.*, books.title AS book_title, books.author AS book_author,
      members.name AS member_name,
      CASE WHEN returned_on IS NOT NULL THEN 'returned'
           WHEN due_date < ? THEN 'overdue' ELSE 'active' END AS status
    FROM loans JOIN books ON books.id = book_id JOIN members ON members.id = member_id
    ORDER BY returned_on IS NOT NULL, due_date, loans.id
  `).all(today);
  return { books, members, loans, categories, today, defaultDue: day(14) };
}

export class LibraryError extends Error {
  constructor(message, code, field) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

function requireRecord(record, label) {
  if (!record) throw new LibraryError(`${label} could not be found.`, 'not_found');
  return record;
}

function activeCopies(db, bookId) {
  return db.prepare('SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_on IS NULL')
    .get(bookId).count;
}

function saveUniqueRecord(write, constraint, message, field) {
  try {
    return write();
  } catch (error) {
    if (error.message?.includes(`UNIQUE constraint failed: ${constraint}`)) {
      throw new LibraryError(message, 'conflict', field);
    }
    throw error;
  }
}

export function insertBook(db, { title, author, isbn, category, copies, description }) {
  return saveUniqueRecord(() => {
    const result = db.prepare(`
      INSERT INTO books (title, author, isbn, category, copies, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(title, author, isbn, category, copies, description);
    return Number(result.lastInsertRowid);
  }, 'books.isbn', 'This ISBN is already in the catalog.', 'isbn');
}

export function updateBook(db, bookId, { title, author, isbn, category, copies, description }) {
  saveUniqueRecord(() => transaction(db, () => {
    requireRecord(db.prepare('SELECT id FROM books WHERE id = ?').get(bookId), 'This book');
    const checkedOut = activeCopies(db, bookId);
    if (copies < checkedOut) {
      throw new LibraryError(`At least ${checkedOut} copies are currently on loan.`, 'conflict', 'copies');
    }
    db.prepare(`
      UPDATE books SET title = ?, author = ?, isbn = ?, category = ?, copies = ?, description = ?
      WHERE id = ?
    `).run(title, author, isbn, category, copies, description, bookId);
  }), 'books.isbn', 'This ISBN is already in the catalog.', 'isbn');
}

export function insertMember(db, { name, email }) {
  return saveUniqueRecord(() => {
    const result = db.prepare('INSERT INTO members (name, email, joined_on) VALUES (?, ?, ?)')
      .run(name, email, day());
    return Number(result.lastInsertRowid);
  }, 'members.email', 'This email is already registered.', 'email');
}

export function updateMember(db, memberId, { name, email }) {
  saveUniqueRecord(() => {
    const result = db.prepare('UPDATE members SET name = ?, email = ? WHERE id = ?')
      .run(name, email, memberId);
    if (!result.changes) throw new LibraryError('This member could not be found.', 'not_found');
  }, 'members.email', 'This email is already registered.', 'email');
}

export function checkOutBook(db, { bookId, memberId, checkoutDay, dueDate }) {
  return transaction(db, () => {
    const book = requireRecord(db.prepare('SELECT copies FROM books WHERE id = ?').get(bookId), 'This book');
    requireRecord(db.prepare('SELECT id FROM members WHERE id = ?').get(memberId), 'This member');
    const existing = db.prepare(`
      SELECT id FROM loans WHERE book_id = ? AND member_id = ? AND returned_on IS NULL
    `).get(bookId, memberId);
    if (existing) {
      throw new LibraryError('This member already has a copy of this book.', 'conflict', 'memberId');
    }
    if (activeCopies(db, bookId) >= book.copies) {
      throw new LibraryError('All copies of this book are currently on loan.', 'conflict', 'bookId');
    }
    const result = db.prepare(`
      INSERT INTO loans (book_id, member_id, checked_out_on, due_date) VALUES (?, ?, ?, ?)
    `).run(bookId, memberId, checkoutDay, dueDate);
    return Number(result.lastInsertRowid);
  });
}

export function returnLoan(db, loanId) {
  requireRecord(db.prepare('SELECT id FROM loans WHERE id = ?').get(loanId), 'This loan');
  db.prepare('UPDATE loans SET returned_on = ? WHERE id = ? AND returned_on IS NULL')
    .run(day(), loanId);
}
