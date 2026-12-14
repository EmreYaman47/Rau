# Campus Library

A small circulation desk for a campus library. Staff can find books, register members, check out available copies and record returns. The Overdue view lists open loans whose due dates have passed.

**[Download Campus Library (ZIP, 13 MB)](https://raw.githubusercontent.com/EmreYaman47/Rau/main/downloads/Campus-Library.zip)** · Includes the source code, tests, setup instructions and both videos.

## Video demos

- [Loans and returns (0:58)](https://raw.githubusercontent.com/EmreYaman47/Rau/main/campus-library/campus-library-demo.mp4) — Register a reader, check out a book and process an overdue return. [Download MP4](./campus-library-demo.mp4?raw=true)
- [Catalog management (1:05)](./catalog-management.mp4?raw=true) — Catch a duplicate ISBN, find the existing title and update its copy count. The video uses a separate SQLite file in regular mode to show what survives a server restart.

## Project team

**Mehmet Emre YAMAN** and **Ekrem PINAR**

Mehmet developed the concept for Campus Library, designed the app and implemented most of its features.

AI was also used for technical support and testing.

## Run it

Install Node.js 24 or newer. The database uses Node's built-in `node:sqlite` module, so older versions cannot start the app. Check with `node -v`. From this folder, run `npm ci` once, then choose one of these:

| Command | Data |
| --- | --- |
| `npm start` | Regular use. The first run creates `data/library.sqlite` with nine sample books, five fictional members and example loans. Later runs keep every change. |
| `npm run demo` | Class demo. Every launch starts from the same fresh sample records in an in-memory database. Changes disappear when you stop the server, and `data/library.sqlite` is never opened or changed. |

Open [Campus Library](http://127.0.0.1:3000). Set `CAMPUS_LIBRARY_PORT` to use another port. Run `npm run dev` to restart the development server when source files change.

## Four screens

| Screen | What you can do |
| --- | --- |
| Catalog | Search by title, author or ISBN. Filter by category or availability. Add books. |
| Book detail | See available and total copies, edit the book, check out a copy and review its loan history. |
| Members | Register and edit members, search by name or email and open a member’s loan history. |
| Loans | Check out and return books. Switch between active, overdue and returned loans. |

## Demo

Start the server with `npm run demo` so the steps below match the sample data. Stop it with Ctrl+C and start it again to repeat the demo from the beginning. Step 3 refreshes the browser page; the record stays because the server keeps running.

1. Open **Piranesi** from the catalog. One of its two copies is already on loan.
2. Select **Check out book**, choose Amelia Reed and keep the proposed due date. Availability changes to **0 of 2**.
3. Refresh the page and check that the new loan is still there.
4. Open **Overdue**. Return Maya Santos’s overdue copy of Piranesi. The overdue list updates and a copy becomes available again.
5. Open **Loans → Returned** to show where the record went.

## Small fixes between versions

I didn’t make a separate commit for every small fix. A few ended up in the larger updates.

For example, sending `2.5` for **Total copies** used to give me “Choose a valid record.” It sounded like I’d picked the wrong book. I changed the message to “Enter a whole number of copies from 1 to 50.”

The app also tried to read every server response as JSON, even when it got an HTML error page. I added a check so the app can show the HTTP error code in that case.

Repeating the *Piranesi* demo was a bit awkward. If I checked out the last copy and restarted the app, it was still on loan. That’s exactly what I wanted for everyday use, so I added a separate demo mode. With `npm run demo`, I can start over without touching the regular database.

I added tests for two cases that are hard to show in the demo. If two people try to borrow the last copy at the same time, only one gets it. If the same return goes through twice, the available count only goes up once.

## How it follows the course examples

| Material from Teams | Where to see the same idea in Campus Library |
| --- | --- |
| SampleWebApp | `server.js` opens the database and starts the server. `app.js` defines Express routes and validation. `db.js` holds the SQLite tables and queries. |
| Review Q15 and Q17 | `public/app.js` builds elements with DOM methods, adds record values as text nodes and updates a list with `replaceChildren`. |
| Review Q28 and Q46 | The browser checks the HTTP result from `fetch`. Express validates the form values again and returns a JSON message for the field if it rejects a request. |
| Review Q54, Q56 and Q60 | A loan joins a book and a member. A checkout checks availability and inserts the loan in one transaction. |

For example, the **Check out** form sends `POST /api/loans`. Express validates the book, member and date. SQLite records the loan. The browser reloads the catalog data, so the availability and loan history show the same result.

Run `npm test` to exercise the API with an in-memory SQLite database. The tests cover validation, due dates, the last available copy and return history.

## References

- [Open Library](https://openlibrary.org/advancedsearch) supports searching by title and author. Campus Library uses a single search field and keeps its lending records in its own database.
- [Koha Circulation](https://koha-community.org/manual/24.05/en/html/circulation.html) documents checkouts, returns and due dates. This project keeps those operations together around book and member records.
- [Libib Lending](https://support.libib.com/libib/website/lending.html) shows how staff can review checkouts and lending history. The project gives overdue loans a direct route from the sidebar.
- Demo jacket images come from the [Open Library Covers API](https://openlibrary.org/dev/docs/api/covers).
