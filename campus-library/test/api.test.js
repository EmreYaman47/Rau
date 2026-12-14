import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../app.js';
import { day, openLibrary } from '../db.js';

async function openTestLibrary(context) {
  const db = openLibrary(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  return async (path, method = 'GET', body) => {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  };
}

test('catalog, members and overdue loans use the same library records', async (context) => {
  const request = await openTestLibrary(context);
  const { status, data } = await request('library');
  assert.equal(status, 200);
  assert.equal(data.books.length, 9);
  const bester = data.books.find((book) => book.isbn === '9780575094192');
  assert.equal(bester.title, 'The Stars My Destination');
  assert.equal(bester.author, 'Alfred Bester');
  assert.equal(bester.available, 1);
  assert.equal(data.members.length, 5);
  const overdue = data.loans.filter((loan) => loan.status === 'overdue');
  assert.equal(overdue.length, 2);
  for (const loan of overdue) {
    assert.ok(loan.due_date < data.today);
    assert.equal(data.books.find((book) => book.id === loan.book_id).title, loan.book_title);
    assert.equal(data.members.find((member) => member.id === loan.member_id).name, loan.member_name);
  }
});

test('book and member edits persist and validate their form data', async (context) => {
  const request = await openTestLibrary(context);
  const book = { title: 'The Lab Manual', author: 'A. Writer', category: 'Nonfiction', copies: 1 };
  const invalidBook = await request('books', 'POST', { ...book, title: ' ' });
  assert.equal(invalidBook.status, 400);
  assert.equal(invalidBook.data.field, 'title');
  for (const copies of ['', 2.5, 0, 51]) {
    const invalidCopies = await request('books', 'POST', { ...book, copies });
    assert.equal(invalidCopies.status, 400);
    assert.equal(invalidCopies.data.field, 'copies');
    assert.equal(invalidCopies.data.error, 'Enter a whole number of copies from 1 to 50.');
  }
  const addedBook = await request('books', 'POST', book);
  assert.equal(addedBook.status, 201);
  const editedBook = await request(`books/${addedBook.data.id}`, 'PUT', { ...book, copies: 3 });
  assert.equal(editedBook.status, 200);
  const member = await request('members', 'POST', { name: 'Test Student', email: 'new@example.com' });
  assert.equal(member.status, 201);
  const duplicate = await request('members', 'POST', { name: 'Another Student', email: 'NEW@example.com' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.field, 'email');
  const editedMember = await request(`members/${member.data.id}`, 'PUT', {
    name: 'Updated Student', email: 'new@example.com',
  });
  assert.equal(editedMember.status, 200);
  const { data } = await request('library');
  assert.equal(data.books.find((entry) => entry.id === addedBook.data.id).available, 3);
  assert.equal(data.members.find((entry) => entry.id === member.data.id).name, 'Updated Student');
});

test('a bad due date is rejected and a loan due today is still active', async (context) => {
  const request = await openTestLibrary(context);
  const loan = { bookId: 1, memberId: 1, dueDate: day() };
  const invalid = await request('loans', 'POST', { ...loan, dueDate: '2026-02-31' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.field, 'dueDate');
  assert.equal((await request('loans', 'POST', { ...loan, dueDate: day(-1) })).status, 400);
  const checkedOut = await request('loans', 'POST', loan);
  assert.equal(checkedOut.status, 201);
  const { data } = await request('library');
  assert.equal(data.loans.find((entry) => entry.id === checkedOut.data.id).status, 'active');
});

test('only one requester can check out the last available copy', async (context) => {
  const request = await openTestLibrary(context);
  const results = await Promise.all([1, 2].map((memberId) =>
    request('loans', 'POST', { bookId: 1, memberId, dueDate: day(14) })));
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const { data } = await request('library');
  assert.equal(data.books.find((book) => book.id === 1).available, 0);
  assert.equal(data.loans.filter((loan) => loan.book_id === 1 && !loan.returned_on).length, 2);
});

test('returning a loan restores availability once and keeps the original loan', async (context) => {
  const request = await openTestLibrary(context);
  const checkedOut = await request('loans', 'POST', { bookId: 1, memberId: 1, dueDate: day(14) });
  assert.equal(checkedOut.status, 201);
  const route = `loans/${checkedOut.data.id}/return`;
  assert.equal((await request(route, 'PATCH', {})).status, 200);
  assert.equal((await request(route, 'PATCH', {})).status, 200);
  const { data } = await request('library');
  assert.equal(data.books.find((book) => book.id === 1).available, 1);
  assert.equal(data.loans.find((loan) => loan.id === checkedOut.data.id).status, 'returned');
  assert.equal((await request('loans/999/return', 'PATCH', {})).status, 404);
});
