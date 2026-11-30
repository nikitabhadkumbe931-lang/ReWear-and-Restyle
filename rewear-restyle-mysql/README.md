# ReWear & Restyle - MySQL

Full-stack college project: React + Vite frontend, Node/Express backend, MySQL database.

## Setup
1. Copy `.env.example` to `.env` and put your MySQL root password in DB_PASSWORD.
2. `npm install`
3. Terminal 1: `npm.cmd run server`
4. Terminal 2: `npm.cmd run dev`
5. Open http://localhost:5173

The backend automatically creates database `rewear_restyle`, tables, and the admin account.
Admin: admin@rewear.local / Admin@123

Do not share `.env` or your database password.


## Production-oriented V3 changes
- Cart is now account-specific and stored in MySQL; it is never shared between buyers.
- Checkout reads the authenticated buyer's server-side cart, locks products in a transaction, prevents self-purchase, and clears the cart after a successful order.
- Marketplace, product details, and cart require authentication.
- Buyer-only cart actions are enforced by the API.
- CORS uses FRONTEND_ORIGIN instead of a hard-coded production domain.

Set FRONTEND_ORIGIN in production to your deployed frontend URL.

## V4: going live (single server, one URL)
1. Get a MySQL database (Railway / Aiven / PlanetScale-compatible / your host) and copy its credentials.
2. Copy `.env.example` to `.env` (or set the same variables in your host's dashboard). Set a long random `JWT_SECRET`, your real `FRONTEND_ORIGIN`/`APP_URL`, and `ADMIN_PASSWORD`.
3. `npm install && npm run build && npm start` — Express serves the API, `/uploads` and the built React site from one process.
4. Host on Render / Railway / a VPS (Node 18+). Use a persistent disk for `server/uploads` (or move images to Cloudinary/S3 later).
5. Email verification turns on when `SMTP_*` is set. Online payments turn on when `RAZORPAY_*` is set (test keys first). Otherwise: auto-verified accounts + Cash on Delivery.

## What V4 adds
Email verification, forgot/reset password, rate-limited auth, helmet headers, strong password rule, delivery address, Cash on Delivery + Razorpay (server-side signature check), order timeline (Placed → Confirmed → Shipped → Delivered / Cancelled), payment status, seller order fulfilment, CO₂ awareness section on Home.

## V5: seller verification + admin review
- Sellers must upload: photo, purchase invoice (private), short video, and enter brand, original price, expected price, times worn.
- Items worn more than 5 times are blocked (seller form + server + admin approve button).
- New listings are `pending` and hidden from the marketplace, cart and checkout until an admin approves them.
- Admin dashboard has a review queue: view photo/video/invoice, adjust condition, set the final selling price (suggested from condition), approve or reject with a note.
- Invoices are stored in `server/private` and only the admin or the uploading seller can open them. Back up / persist `server/uploads` and `server/private`.
- Listings that existed before this update stay live automatically.

## V6: CO2 method, OTP, payments, delivery
- CO2e avoided is computed on the server from the item category (`server/impact.js`, explained publicly at `/impact`). Sellers cannot type it in.
- Signup verification by 6-digit OTP (email now; SMS through MSG91 once DLT is approved). OTPs are hashed, expire in 10 min, max 5 tries, 60s resend gap.
- Checkout: Cash on Delivery (up to COD_MAX_AMOUNT) and Razorpay (UPI, cards, netbanking, wallets). Signature is verified on the server; a webhook confirms payments even if the buyer closes the tab; unpaid orders are cancelled after PAYMENT_WINDOW_MIN and the items go back on sale; paid-then-cancelled orders are flagged "Refund Due".
- A cart with items from several sellers becomes one order per seller (each seller ships their own parcel). All share one payment.
- Sellers save a pickup address; when marking an order Shipped they choose the courier and enter the tracking (AWB) number, which the buyer sees.

## V7: OTP-first signup, courier hand-over and delivery proof
- Signup: details wait in `signups`; the account is created only after the 6-digit OTP (sent to email or mobile) is confirmed.
- Seller marks an order shipped with courier + tracking number + a PHOTO of the packed parcel. Buyer is notified and sees the photo.
- Buyer confirms "Product delivered" with a PHOTO of the received parcel. Order becomes Delivered (COD becomes Paid) and the seller is notified and sees the photo.
- Parcel photos are private (`server/private`): only the buyer, that order's seller and admin can open them.
- In-app notifications (bell count on Dashboard link + panel on buyer/seller dashboards, refreshed every 20 s).
- Sellers can no longer mark an order Delivered; only the buyer (or an admin through the API) can.
