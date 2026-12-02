# E-Commerce Website Backend

## Description

This is the backend for an e-commerce web application. It is built with Node.js and Express and demonstrates authentication, role-based administration, product catalog management, orders, and payment integration. Data is stored in MongoDB through Mongoose.

The server is an ES module application, serves its API under `/api`, and includes security middleware such as Helmet, CORS, cookie handling, rate limiting, and role checks.

## Features

### Validation

Request data is validated with **Zod** before controllers run. Zod schemas validate and clean request bodies, route parameters, and queries. Unknown request properties are stripped, values are trimmed or normalized where configured, and invalid input returns a structured `400` response with field-level details. Environment variables are also validated with Zod at startup.

### Database

MongoDB is connected through Mongoose. The default connection is to the local **`ecommerce`** database:

```text
mongodb://127.0.0.1:27017/ecommerce?replicaSet=rs0
```

MongoDB must run as a replica set because order operations use transactions. The database name can be changed by setting `MONGODB_URI` in `.env`.

### API routes

- `GET /health` - Returns the server health status.
- `POST /api/webhooks/flutterwave` - Receives Flutterwave webhook notifications.

#### Authentication: `/api/auth`

- `POST /register` - Registers a user and sets an HTTP-only authentication cookie.
- `POST /login` - Authenticates a user and sets an HTTP-only authentication cookie.
- `POST /logout` - Logs out the current user.
- `GET /me` - Returns the currently authenticated user.

#### Products: `/api/products`

- `GET /` - Lists the public product catalog.
- `GET /:slug` - Gets a product by its slug.
- `POST /` - Creates a product (admin only).
- `PUT /:id` - Updates a product (admin only).
- `DELETE /:id` - Deletes a product (admin only).

#### Orders: `/api/orders`

All order routes require authentication.

- `POST /` - Creates an order and calculates prices on the server.
- `GET /` - Lists the logged-in customer's orders.
- `GET /admin` - Lists every order (admin only).
- `GET /:id` - Gets one order owned by the user.
- `POST /:id/cancel` - Cancels an eligible order.
- `PATCH /:id/status` - Updates an order fulfilment status (admin only).

#### Payments: `/api/payments`

- `POST /initialize` - Initializes a payment for an order.
- `POST /verify` - Verifies a payment transaction and updates the order.

### Other technologies

- MongoDB, Mongoose, and replica-set transactions
- Zod request and environment validation
- JSON Web Tokens and HTTP-only cookies
- bcrypt password hashing
- Flutterwave payment initialization and webhook verification
- Vitest and Supertest

## Installation

### Prerequisites

Install the following on the target computer:

- A current Node.js release with npm
- MongoDB Community Server, including `mongod` and preferably `mongosh`
- Optional: a Flutterwave account with API and webhook credentials

### 1. Enter the server directory

```bash
cd server
npm install
```

### 2. Create the environment file

Copy `env.example` to `.env`:

```bash
cp env.example .env
```

On Windows Command Prompt, use `copy env.example .env` instead.

Configure these values in `.env`:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | API port; defaults to `5000` |
| `MONGODB_URI` | MongoDB connection string; defaults to the local `ecommerce` database |
| `JWT_SECRET` | Required signing secret of at least 32 characters |
| `CLIENT_URL` | Front-end origin allowed by CORS, normally `http://localhost:5173` |
| `CURRENCY` | Three-letter currency code, such as `NGN` or `USD` |
| `FLW_SECRET_KEY` | Flutterwave secret API key |
| `FLW_SECRET_HASH` | Flutterwave webhook secret hash; must match the dashboard setting |

Generate a JWT secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never commit `.env` or real payment credentials.

### 3. Start MongoDB as a replica set

The project expects a local replica set named `rs0`. Create its data directory if needed, then run:

```bash
mkdir -p data/db
npm run db:start
```

This starts MongoDB with `./data/db` as the database path. If the replica set has not been initialized, open a second terminal and run:

```bash
mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
```

Wait until `rs.status().ok` is `1`, then keep MongoDB running while using the API.

For a hosted MongoDB deployment, use a connection string that points to a database containing a replica set or production cluster and replace `MONGODB_URI` accordingly.

### 4. Seed the database

Seed an admin, a test customer, and sample products:

```bash
npm run seed
```

The seed operation is safe to re-run. It adds missing users and products and preserves existing seeded user passwords. To delete and recreate only the seeded users and all products, use:

```bash
npm run seed:reset
```

The reset command refuses to run when `NODE_ENV=production`. Optional seed environment variables are:

- `SEED_ADMIN_EMAIL`
- `SEED_ADMIN_PASSWORD`

## Usage

Start the development server with automatic reload:

```bash
npm run dev
```

Or start it normally:

```bash
npm start
```

The API is available at `http://localhost:5000` by default. Confirm it is running with:

```bash
curl http://localhost:5000/health
```

If the front end is running with Vite, its usual origin is `http://localhost:5173`; keep that value in `CLIENT_URL` unless the application is hosted elsewhere.

### Tests

Run the test suite:

```bash
npm test
```

Tests use MongoDB Memory Server, so they do not require the local seeded database to be running.

## Contributing

Contributions are welcome for learning and project-improvement purposes. Before submitting a change:

1. Create a focused branch.
2. Keep request validation schemas in `src/validators` and route middleware in `src/routes` or `src/middleware`.
3. Add or update Vitest coverage for behavior changes.
4. Run `npm test` and confirm the API starts with the example environment configuration.
5. Do not add `.env`, database data, credentials, or generated secrets to commits.

## License

**No license is currently granted for this project.** The absence of a license is deliberate: the author has chosen not to provide permission for reuse, modification, distribution, or commercial use. All rights are reserved unless the author expressly grants a separate written license.

You may inspect the source for personal review, but do not assume copying or reuse is permitted.
