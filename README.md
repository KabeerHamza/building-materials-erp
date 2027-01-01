# Building Materials ERP (MERN)

Sales, stock and customer accounts for a building materials business with several branches.
Built with **MongoDB, Express 5, React 19 and Node.js**, with Vite, Mongoose, React Router and TanStack Query.

All names, products, phone numbers and figures in the demo are invented.

![Dashboard](docs/dashboard.png)

| Sign-in | Invoice |
| --- | --- |
| ![Sign-in](docs/login.png) | ![Invoice](docs/invoice.png) |

| Generate Invoice | Assign Role |
| --- | --- |
| ![Generate Invoice](docs/sale.png) | ![Assign Role](docs/roles.png) |

## What it does

- **Sales**: account, walk-in and partner invoices, drafts, a preview before saving, estimates, storekeeper copies, printing
- **Payments**: cash, transfer and POS, split payments, receipts, reversals
- **Customers and partners**: running balances and a full ledger
- **Inventory**: products, groups, supply batches, price updates, corrections, and a ledger of every stock movement
- **Reports**: sales summary and profit, stock worth, daily balances, expenses
- **Administration**: branches, staff, roles with access per page, JSON backup, tiles calculator

## Run it

You need Node.js 22.12 or later and MongoDB 7 or later on `localhost:27017`.

```bash
npm install
cp server/.env.example server/.env    # then change SESSION_SECRET
npm run seed                          # fills the building_materials_demo database
npm run dev                           # app on http://localhost:5173, API on port 5000
```

Sign in as `superadmin`, `admin`, `manager`, `cashier` or `store`. The password for all of them is `Demo@Build1`.

For a single server on port 5000, use `npm run build` and then `npm start`.
`npm run seed -- --reset` erases the demo database and fills it again.

## Tests

```bash
npm test
```

The tests run the real API against temporary databases on your MongoDB and drop them afterwards. They cover double-clicked
checkouts, rollback when one item is short, simultaneous payments, edits, cancellations, register totals and access rules. At the end they
check that every balance equals its ledger and every stock figure equals its movements. CI runs them on a replica set.

## How it keeps the figures right

- Money is stored as whole kobo, never as decimals.
- Taking stock is one conditional update (`quantity >= needed`), so two tills cannot sell the same last item.
- A product in someone's cart is reserved for them that day by a unique index.
- An invoice, its stock, its ledger rows and its payments are saved together or not at all. On a replica set this is a
  MongoDB transaction. A standalone server has no transactions, so a failed step undoes the earlier ones. That does not
  cover the server losing power half-way, so **use a replica set (or Atlas) for real business data**.
- Only a customer's latest transaction can be cancelled or reversed, so ledger balances always follow on.

## Security

Argon2id passwords, sessions stored on the server with a 10-minute idle limit, `SameSite=Strict` cookies, sign-in rate
limiting, input validation on every route, and permissions checked by the API as well as the menu. Before real use, set
`NODE_ENV=production`, a long `SESSION_SECRET`, `COOKIE_SECURE=true` behind HTTPS, and do not load the demo data.

## Layout

```
server/src/models     collections and indexes
server/src/lib        checkout, ledger, stock and all-or-nothing saves
server/src/routes     API
server/test           API tests
client/src/pages      screens
client/src/components layout and shared controls
```

## Licence

MIT
