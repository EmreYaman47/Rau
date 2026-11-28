# Campus Library

A small circulation desk for a campus library. Staff can find books, register members, check out available copies and record returns. The Overdue view lists open loans whose due dates have passed.

## Run it

Install Node.js 24 or newer. From this folder, run:

```sh
npm ci
npm start
```

Open [Campus Library](http://localhost:3000). The first run creates `data/library.sqlite` and adds eight sample books, five fictional members and example loans. Subsequent runs keep the existing records. To use another port, set `CAMPUS_LIBRARY_PORT` before starting.

## Four screens

| Screen | What you can do |
| --- | --- |
| Catalog | Search by title, author or ISBN. Filter by category or availability. Add books. |
| Book detail | See available and total copies, edit the book, check out a copy and review its loan history. |
| Members | Register and edit members, search by name or email and open a member’s loan history. |
| Loans | Check out and return books. Switch between active, overdue and returned loans. |

## Demo

1. Open **Piranesi** from the catalog. One of its two copies is already on loan.
2. Select **Check out book**, choose Amelia Reed and keep the proposed due date. Availability changes to **0 of 2**.
3. Refresh the page and check that the new loan is still there.
4. Open **Overdue**. Return Maya Santos’s overdue copy of Piranesi. The overdue list updates and a copy becomes available again.
5. Open **Loans → Returned** to show where the record went.

## How the code is laid out

- `public/index.html`, `styles.css` and `app.js` make the browser interface. The browser requests JSON from Express.
- `server.js` validates book and member details, and handles lending and returns. At checkout it checks the available count and inserts the loan inside one SQLite transaction.
- `db.js` sets up three tables: books, members and loans. A loan connects one book with one member. Availability is total copies minus open loans. A return sets the returned date and preserves loan history.

## References

- [Open Library](https://openlibrary.org/advancedsearch) supports searching by title and author. Campus Library uses a single search field and keeps its lending records in its own database.
- [Koha Circulation](https://koha-community.org/manual/24.05/en/html/circulation.html) documents checkouts, returns and due dates. This project keeps those operations together around book and member records.
- [Libib Lending](https://support.libib.com/libib/website/lending.html) shows how staff can review checkouts and lending history. The project gives overdue loans a direct route from the sidebar.
- Demo jacket images come from the [Open Library Covers API](https://openlibrary.org/dev/docs/api/covers).
