# Customer Management System

A full-stack web application with three parts:

- **Customer manager** (`/customers`): add, search, edit and delete customers, each with an optional photo. Administrator sign-in required.
- **SS Home Stay website with dynamic menus** (`/` and its pages): the navigation bar is read from the database. Every menu item opens a real page; Book Now and Request a Quote are working enquiry forms. Visitors can register an account and use Forgot Password.
- **Admin dashboard** (`/admin`): after signing in, an administrator adds, edits, orders, activates, deactivates and deletes main menus and their submenus (the website follows, with a dropdown for a menu that has submenus), edits the website's text and pictures (`/admin/content`), manages user accounts and their roles (`/admin/users`), reads and handles website enquiries (`/admin/enquiries`) and opens the customer manager.

> **Built for private use on your own computer.** Everything except the public website pages needs the administrator's sign-in, and by default the API only answers the computer it runs on. See [Who can use the app](#who-can-use-the-app). A hosted deployment is possible only through an explicit opt-in switch; see [Hosted deployment](#hosted-deployment-vercel-optional).

> **The data is not in this repository.** Customers, menus, website content, accounts and photos live in AWS (DynamoDB and S3), in whichever AWS account the `backend/.env` file points to. A new clone has no `.env` and no AWS resources, so **it does not run until you do the [first-time setup](#first-time-setup)** below with your own authorized AWS access. [Demo mode](#demo-mode-no-aws) runs the app without any AWS account, to try it first.

## Technology stack

| Part | Technology |
|---|---|
| Frontend | React 18, Vite 7 (JavaScript, no TypeScript) |
| Backend | Python, FastAPI, Pydantic 2, Uvicorn, boto3 (AWS SDK), PyJWT |
| Data | AWS DynamoDB: `Customers` (customer records), `Menus` (website menus and submenus), `Inquiries` (enquiries), `Users`, `Roles`, `UserRoles` (accounts and roles), `SiteContent` (website content) |
| Files | A private AWS S3 bucket for photos and website pictures (shown through short-lived presigned links) |
| Email | Amazon SES, only for Forgot Password (optional) |
| Backend tests | pytest, with a mock AWS (moto), so they never touch real AWS |
| Frontend tests | Vitest + Testing Library (unit and component), Playwright (browser end to end) |

Package versions are in `backend/requirements.txt` and `frontend/package.json` (`frontend/package-lock.json` pins the frontend exactly). The backend requirements are minimum versions, not pins. The project was last verified with Python 3.10.11, FastAPI 0.162, boto3 1.44, Node.js 22.20 and npm 11.19.

```
Browser (React) ──► FastAPI (this computer only) ──► DynamoDB "Customers" table
       ▲                                ├─────────► DynamoDB "Menus" table
       │                                ├─────────► DynamoDB "Inquiries" table
       │                                ├─────────► DynamoDB "Users", "Roles", "UserRoles" tables
       │                                ├─────────► DynamoDB "SiteContent" table
       │                                ├─────────► S3 private bucket
       │                                └─────────► Amazon SES (Forgot Password email, optional)
       └──── short-lived presigned image URLs ────┘
```

## Contents

1. [Quick start for a new computer](#quick-start-for-a-new-computer)
2. [Prerequisites](#prerequisites)
3. [First-time setup](#first-time-setup) (steps 1 to 11)
4. [Run the app](#run-the-app)
5. [Demo mode (no AWS)](#demo-mode-no-aws)
6. [Who can use the app](#who-can-use-the-app)
7. [macOS and Linux](#macos-and-linux)
8. [Configuration](#configuration)
9. [Tests and build](#tests-and-build)
10. [API](#api)
11. [Troubleshooting](#troubleshooting) and [Managing the website's content](#managing-the-websites-content)
12. [Things that are specific to the original computer](#things-that-are-specific-to-the-original-computer)
13. [Hosted deployment (Vercel, optional)](#hosted-deployment-vercel-optional)
14. [Putting the project on GitHub](#putting-the-project-on-github-for-the-project-owner)
15. [Project layout](#project-layout) and [Security notes](#security-notes)

## Quick start for a new computer

What you need to bring: **Git, Python, Node.js, and an AWS account you are authorized to use** (see [Prerequisites](#prerequisites)). Nothing else comes with the repository: no AWS keys, no `.env`, no data.

| Step | What | Where |
|---|---|---|
| 1 | Clone the repository | [Step 1](#step-1-get-the-code) |
| 2 | Create the Python virtual environment and install the backend packages | [Step 2](#step-2-backend-python-environment-and-packages) |
| 3 | Get AWS access: an IAM user, an access key, an AWS profile on this computer | [Step 3](#step-3-aws-account-iam-user-and-the-aws-cli) |
| 4 | Create `backend/.env` (region, profile, bucket name) | [Step 4](#step-4-backend-environment-file-backendenv) |
| 5 | Create the DynamoDB tables and the S3 bucket | [Step 5](#step-5-create-the-aws-resources-one-time) |
| 6 to 8 | Load the website's menus and content, then make the administrator sign-in | [Steps 6, 7, 8](#step-6-website-menus-one-time) |
| 9 | (Optional) Email for Forgot Password | [Step 9](#step-9-email-for-forgot-password-optional) |
| 10 | Install the frontend packages and point it at the backend | [Step 10](#step-10-frontend) |
| 11 | Start both servers and check `/health` | [Run the app](#run-the-app) |

Want to see the app before touching AWS? Do only steps 1, 2 and 10, then follow [Demo mode](#demo-mode-no-aws).

## Prerequisites

| Software | Version | Needed for |
|---|---|---|
| Git | any recent version | cloning |
| Python | 3.10 or later, with `pip` and the `venv` module (developed on 3.10.11) | the backend |
| Node.js with npm | 22.12 or later 22.x, 24.x, or 26 and later (developed on 22.20). Node 20.19 or later satisfies Vite's own limit, but **versions 23 and 25 and anything older than 22.12 cannot run the frontend tests** (`vitest` 5 refuses them) | the frontend |
| An AWS account | one you may create IAM users and resources in, or an IAM user from someone who administers one | DynamoDB, S3 (and SES for email) |
| AWS CLI v2 | optional but recommended | creating the profile, checking access |
| A modern browser | Chrome, Edge or Firefox | the website |

The author runs the app on Windows 11 with PowerShell. The commands in this README are for **Windows PowerShell**; the same steps in `bash` are in [macOS and Linux](#macos-and-linux) (these were not run on a Mac or Linux machine by the author, only the identical commands on Windows).

Check what you have:

```powershell
git --version
python --version      # 3.10 or later (on Windows, "py -3 --version" also works)
node --version        # see the table above
npm --version
aws --version         # optional
```

## First-time setup

Do these steps once, in order.

### Step 1. Get the code

```powershell
git clone https://github.com/<owner>/<repository>.git
cd <repository>
```

Use the address of the repository you were given. The folder you land in (the *project folder*) holds `backend` and `frontend`. Steps 2 to 9 run inside the `backend` folder (`cd backend`, which Step 2 does), Step 10 inside `frontend`. Commands that need a different folder say so.

> **Keep the project folder outside OneDrive, Dropbox or Google Drive if you can.** Synced folders copy `backend/.venv` and `frontend/node_modules` (tens of thousands of files), and a synced `.env` is a secret that leaves the computer.

### Step 2. Backend: Python environment and packages

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

This makes the virtual environment in `backend\.venv` and installs the backend's packages into it. You do **not** need to activate it: every command in this README calls `.venv\Scripts\python.exe` directly. (If you prefer to activate it, `.venv\Scripts\Activate.ps1`; PowerShell may refuse to run that script until you allow it with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.)

Install from `backend\requirements.txt`. The `requirements.txt` in the **project folder** is only for the optional [hosted deployment](#hosted-deployment-vercel-optional) and does not include the test tools.

Check it worked:

```powershell
.venv\Scripts\python.exe -c "import fastapi, boto3; print('backend packages OK')"
```

### Step 3. AWS account, IAM user and the AWS CLI

The app reads and writes **your** AWS account. Nobody can share their keys through the repository, so each developer sets up their own access.

**Which AWS account?** Either:

- **Your own (or your team's) account.** The app starts empty and Steps 5 to 8 fill it with the website's default menus and text. This is the normal choice for a new developer. The original developer's customers, accounts and photos are *not* copied.
- **The original developer's account.** Only if they give you an IAM user for it. You then work on their real data (every add, edit and delete in the app changes it). Ask them for the region, table and bucket names to put in `.env`.

**Create an IAM user and an access key** (in the AWS console, as a user allowed to manage IAM):

1. **IAM > Users > Create user.** Any name, for example `customer-management-dev`. It does not need console access.
2. **Set permissions > Attach policies directly > Create policy > JSON**, and paste the policy below (see "Permissions" at the end of this step), or attach an administrator policy if this is your own sandbox account.
3. Open the user > **Security credentials > Create access key** > use case **Command Line Interface (CLI)**. Copy the *Access key ID* and *Secret access key* now; the secret is shown only once. **Never put them in the repository, in `.env`, in a chat or in an email.**

**Put the key on this computer as an AWS profile.** With the AWS CLI installed:

```powershell
aws configure --profile customer-management
```

It asks for four things: the access key ID, the secret access key, the **default region** (for example `ap-south-1`; use the one you will use for `AWS_REGION` in Step 4) and an output format (press Enter). It writes `C:\Users\<you>\.aws\credentials` and `...\.aws\config`. You can choose another profile name; it must match `AWS_PROFILE` in `.env`.

Without the AWS CLI, create `C:\Users\<you>\.aws\credentials` by hand (on macOS and Linux `~/.aws/credentials`):

```ini
[customer-management]
aws_access_key_id = your-key-id
aws_secret_access_key = your-secret
```

Check that AWS accepts the key (this only reads):

```powershell
aws sts get-caller-identity --profile customer-management
```

Without the CLI, `backend\.venv\Scripts\python.exe -c "import boto3; print(boto3.Session(profile_name='customer-management').client('sts').get_caller_identity()['Account'])"` does the same. Company accounts that use single sign-on can use an SSO profile instead (`aws configure sso`, then `aws sso login --profile <name>`); that is standard boto3 behaviour, not something the author has tried with this app.

**Permissions.** Running the app needs the permissions listed in [Step 5](#step-5-create-the-aws-resources-one-time). As one IAM policy (replace `<REGION>`, `<ACCOUNT_ID>` and `<BUCKET>`; the table names are the defaults, so change them only if you change them in `.env`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AppTables",
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
                 "dynamodb:Query", "dynamodb:Scan", "dynamodb:ConditionCheckItem", "dynamodb:DescribeTable"],
      "Resource": [
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Customers",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Menus",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Inquiries",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/SiteContent",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Users",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Roles",
        "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/UserRoles"
      ]
    },
    {
      "Sid": "Photos",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::<BUCKET>/*"
    },
    {
      "Sid": "ForgotPasswordEmail",
      "Effect": "Allow",
      "Action": "ses:SendEmail",
      "Resource": "*"
    }
  ]
}
```

(Drop the `ForgotPasswordEmail` statement if you will not set up email.) That policy is enough to **run** the app. The one-time `create_resources.py` in Step 5 also needs to create things, so whoever runs it needs, in addition: `dynamodb:CreateTable`, `dynamodb:DescribeTimeToLive`, `dynamodb:UpdateTimeToLive` on those tables, and `s3:CreateBucket`, `s3:ListBucket`, `s3:GetBucketPublicAccessBlock`, `s3:PutBucketPublicAccessBlock`, `s3:GetBucketVersioning`, `s3:PutBucketVersioning` and `s3:PutLifecycleConfiguration` on the bucket. If your AWS user is an administrator, you need no policy. Without table-creation rights, ask your AWS administrator to run Step 5, or create the tables and bucket by hand as described there.

### Step 4. Backend environment file (`backend\.env`)

`backend\.env` holds this computer's settings. It is **git-ignored, so it is not in the clone**: you make it from the template.

```powershell
cd backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Open `backend\.env` and set the lines below. They are the only ones you must change; every other line of the template is optional and commented out. In `.env.example` the `AWS_PROFILE` line starts with `#`, so remove the `#`.

```ini
AWS_REGION=ap-south-1
AWS_PROFILE=customer-management
DYNAMODB_TABLE=Customers
S3_BUCKET=choose-a-globally-unique-bucket-name
FRONTEND_ORIGINS=http://localhost:5173
```

| Line | What to put |
|---|---|
| `AWS_REGION` | The AWS region of your tables and bucket, for example `ap-south-1`. The app takes the region **from this line, not from the AWS profile**. Choose it once and keep it |
| `AWS_PROFILE` | The profile name from Step 3 |
| `DYNAMODB_TABLE` | The customers table name; leave `Customers` |
| `S3_BUCKET` | The photo bucket's name. S3 names are unique across **all** AWS accounts in the world: lowercase letters, digits and hyphens, 3 to 63 characters. `your-private-customer-images-bucket` from the template is taken, choose your own |
| `FRONTEND_ORIGINS` | The address of the website in the browser. `http://localhost:5173` is the default |

Do not type `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` or `AUTH_SECRET` by hand: [Step 8](#step-8-administrator-sign-in-one-time) writes them. The full list of variables is in [Configuration](#configuration). **Never commit `.env`** and never paste its contents anywhere.

If an AWS key is already in `.env` (not recommended), `.venv\Scripts\python.exe migrate_credentials.py` moves it to `~/.aws/credentials` for you. It checks the key with AWS first and never prints it.

### Step 5. Create the AWS resources (one time)

The app needs these AWS resources to exist, in the region named by `AWS_REGION`, **before** it can start working. Nothing creates them automatically when the backend starts: without them every page that needs data answers `502` ("DynamoDB table not found. Run create_resources.py to create it.").

| Resource | Default name (setting) | Key | Used for |
|---|---|---|---|
| DynamoDB table | `Customers` (`DYNAMODB_TABLE`) | `id` | customers |
| DynamoDB table | `Menus` (`MENUS_TABLE`) | `tenant_id` + `menu_id` | website menus and submenus |
| DynamoDB table | `Inquiries` (`INQUIRIES_TABLE`) | `tenant_id` + `inquiry_id` | Book Now and Request a Quote enquiries |
| DynamoDB table | `SiteContent` (`CONTENT_TABLE`) | `tenant_id` + `content_id` | website text, listings and the image library |
| DynamoDB table | `Users` (`USERS_TABLE`) | `user_id` | accounts; also sign-out, lock-out, rate-limit and password-reset records. Time-to-live on the attribute `ttl` |
| DynamoDB table | `Roles` (`ROLES_TABLE`) | `role_id` | the roles `admin` and `user` |
| DynamoDB table | `UserRoles` (`USER_ROLES_TABLE`) | `user_id` + `role_id` | which account holds which role |
| S3 bucket | your name (`S3_BUCKET`) | | customer photos and website pictures, private |

Every key is a string; each table uses on-demand billing (`PAY_PER_REQUEST`); the first key listed is the partition key and the second the sort key. The tables must be in the same region as `AWS_REGION`.

The script below creates all of them, so you normally do not make anything by hand. If you cannot run it (no permission to create tables), ask your AWS administrator to create the tables with exactly those names and keys, and the bucket as described below, and then continue with Step 6. Run the script from the `backend` folder:

This creates the `Customers`, `Menus`, `Inquiries`, `Users`, `Roles`, `UserRoles` and `SiteContent` tables and a private S3 bucket, and puts the two roles `admin` and `user` into `Roles`. It keeps existing resources, so it is safe to run again (for example to add the account tables to an existing setup, which Register needs). It never changes an existing table's data, and an existing role is never overwritten. A bucket is only set up when the script creates it: a new bucket gets public access blocked, versioning and a lifecycle rule (old versions expire after 30 days). An **existing** bucket is never changed; the script only reports its public-access and versioning state, and tells you what to set by hand. If it cannot tell whether the bucket exists (for example a 403 because the name belongs to someone else), it stops without creating anything. For the `Users` table it also switches on DynamoDB's time-to-live setting (attribute `ttl`), which deletes expired sign-out and failed-login records by itself; if your AWS user may not change that setting, the script says so and the app still works (expired records are ignored, they just pile up until you enable it in the console).

```powershell
.venv\Scripts\python.exe create_resources.py            # all seven tables and the bucket
.venv\Scripts\python.exe create_resources.py --table    # customers table only
.venv\Scripts\python.exe create_resources.py --menus    # menus table only
.venv\Scripts\python.exe create_resources.py --inquiries  # enquiries table only
.venv\Scripts\python.exe create_resources.py --auth     # Users, Roles and UserRoles tables (and the two roles)
.venv\Scripts\python.exe create_resources.py --content  # website content table only
.venv\Scripts\python.exe create_resources.py --bucket   # bucket only
```

Running the app needs these permissions:

- **S3:** `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`
- **DynamoDB, `Customers` table:** `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:DeleteItem`, `dynamodb:Scan`, `dynamodb:DescribeTable`
- **DynamoDB, `Menus`, `Inquiries`, `Users`, `Roles` and `UserRoles` tables:** `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:DeleteItem`, `dynamodb:Query`, `dynamodb:Scan` (a new account is written with one transaction of conditional `PutItem`s)
- **DynamoDB, `SiteContent` table:** `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:DeleteItem`, `dynamodb:Query`
- **Amazon SES (Forgot Password):** `ses:SendEmail` on your verified sender identity
- **Also:** `dynamodb:ConditionCheckItem` on `Menus` (moving a menu under another parent) and `dynamodb:UpdateItem` on `Users` and `Inquiries` (account status, marking an enquiry)

The setup script also needs permission to create the tables and bucket and to configure the bucket.

### Step 6. Website menus (one time)

Load the website's navigation into the `Menus` table: Home, About Us, **Location** (Dehradun, Chandigarh, Shimla, Delhi, Hyderabad), **Car** (Car Rental, Self Drive Cars, With Driver, Luxury Cars), Tour, Book Now, Request a Quote, Login, Register. It does nothing if the tenant already has menus, so it never duplicates or overwrites.

```powershell
.venv\Scripts\python.exe seed_menus.py
```

After this the menus are managed from `/admin`; the website has no menu items written into its code.

If a run stopped half way (a network error, say) the table holds only some of the menus and a plain re-run changes nothing, on purpose, so it never brings back a menu you deleted. Finish it with `.venv\Scripts\python.exe seed_menus.py --complete`: it adds only the original menus that have no menu for their address yet, and never changes or duplicates an existing one.

Menus can have **submenus**: a menu whose `parent_menu_id` names another menu. The existing menus have no `parent_menu_id`, so they stay main menus and nothing in the `Menus` table was changed to add this.

**A website whose menus are still a flat list** (the locations side by side in the bar) is grouped with `--dropdowns`. It adds `Home`, `Location` and the four car services, moves the five places under `Location`, and draws `About Us` as a plain link. It deletes nothing. The first command only previews; `--apply` writes, after saving the menus to `menus-backup-<time>.json` in `backend`, and `--restore` with that file undoes it (edits made to those menus since are undone too).

```powershell
.venv\Scripts\python.exe seed_menus.py --dropdowns            # preview, writes nothing
.venv\Scripts\python.exe seed_menus.py --dropdowns --apply    # make the changes
.venv\Scripts\python.exe seed_menus.py --restore menus-backup-....json
```

**How the website uses the menus.** A menu with active submenus shows as a dropdown button (hover, click, tap or keyboard); without any it is a plain link. Everything is managed on `/admin`, so new places and car services need no code change:

- A submenu of a menu whose address is `/car` or `/tour` opens a page that asks for a car or tour quote. Other new addresses open a destination page.
- Dropdowns under `/location` get a pin icon and those under `/car` a car icon.
- The home page offers the menus drawn as buttons (except `Home`) and `About Us`. The footer lists the plain links, with the submenus of a grouping menu such as `Location` in its place.

**A website whose menus were made before Register existed** gets the Register link with `seed_menus.py --add-register`. It adds one menu (Register, `/register`) right after Login, only if no menu leads to `/register` yet, and changes nothing else. Or do it by hand on `/admin`: Add menu, name `Register`, URL `/register`.

```powershell
.venv\Scripts\python.exe seed_menus.py --add-register
```

### Step 7. Website content (one time)

Put the text the website already shows into the `SiteContent` table, so it can be edited on the admin page. Run it after the menus exist:

```powershell
.venv\Scripts\python.exe seed_content.py            # preview, writes nothing
.venv\Scripts\python.exe seed_content.py --apply    # add and publish
```

A page that already has content is left alone, so it never overwrites or duplicates. The website looks the same afterwards.

Then turn the places and car services already in the menus into **listings** (cards with their own pages):

```powershell
.venv\Scripts\python.exe seed_listings.py            # preview, writes nothing
.venv\Scripts\python.exe seed_listings.py --apply    # add and publish
.venv\Scripts\python.exe seed_listings.py --undo     # take them out again
```

Each keeps its menu's address, and the menus are not changed. The `/location` and `/car` pages then show cards instead of the short list of links.

### Step 8. Administrator sign-in (one time)

```powershell
.venv\Scripts\python.exe set_admin.py
```

It asks for a username and a password (at least 12 characters, not the username, not one repeated character) and writes `ADMIN_USERNAME`, a salted password **hash** and a random token-signing `AUTH_SECRET` into `backend\.env`. The password itself is never stored. Run it again to change the password. Restart the backend afterwards. Until it has been run, every route that needs sign-in answers `503`, so the customer manager stays closed.

Setting a new password also replaces the token-signing secret, so every earlier sign-in stops working at the next backend restart. Other options: `--password-stdin` (read the password from a pipe), `--rotate-secret` (same, without changing the password) and `--revoke` (removes the administrator entirely, which closes every protected route). There is no default or built-in password anywhere. If a password was ever shown on screen or pasted into a chat, run `set_admin.py` again to replace it.

To check that the administrator you set up really can sign in and use the admin pages' data, with the backend running, run `.venv\Scripts\python.exe check_admin_login.py` in `backend`. It asks for the username and the password (typed hidden), then prints only PASS or FAIL lines (sign-in, menus, users, roles, enquiries, sign-out). It creates, changes and deletes nothing. The backend address defaults to `http://localhost:9000`; give another as the first argument.

### Step 9. Email for Forgot Password (optional)

Forgot Password emails a 6-digit code through **Amazon SES**, with the AWS credentials the app already uses (no extra keys and no new package). No new table is needed: the temporary reset records are small extra items in the `Users` table.

1. In the AWS console open **Amazon SES** in the region you use (`SES_REGION`, default `AWS_REGION`) and choose **Verified identities > Create identity**. Verify either one email address (SES mails you a link) or a whole domain (add the DNS records it shows).
2. A new SES account is in the **sandbox**: it can only send *to* addresses you have verified too. To email any customer, request **production access** in SES (Account dashboard). Until then, verify the address you test with.
3. Add to `backend\.env`, then restart the backend:

   ```ini
   EMAIL_SENDER=SS Home Stay <no-reply@your-verified-domain.example>
   ```

4. Give the AWS user or role `ses:SendEmail` (see the permissions above).

`/health` (signed in as the administrator) shows `email_configured`. Without `EMAIL_SENDER` the Forgot Password page says the feature is not set up on this server, and nothing is sent. The codes are never written to the log or the database (only a keyed hash of each is stored), so there is no way to read one except in the email itself.

### Step 10. Frontend

From the project folder:

```powershell
cd frontend
npm install

# Points the website at the backend on port 9000
if (-not (Test-Path .env.local)) { "VITE_API_BASE_URL=http://localhost:9000" | Set-Content .env.local -Encoding ascii }
```

`frontend\.env.local` is git-ignored, so **it is not in the clone: you must create it** (the command above does). Without it the website calls `http://localhost:8000`, where nothing is listening, and every page shows "Cannot reach the server". Its port must match the port you start the backend on (9000 below).

### Step 11. Start the app and check it

Follow [Run the app](#run-the-app) next, then check:

1. `http://localhost:9000/health` shows `{"status":"ok","dynamodb":"connected"}`. `"no-credentials"` or `"error"` means the AWS setup (Steps 3 to 5) is not right yet; see [Troubleshooting](#troubleshooting).
2. `http://localhost:5173` shows the website with its navigation bar (from the `Menus` table).
3. `http://localhost:5173/admin` accepts the administrator you made in Step 8, and `http://localhost:5173/customers` lists customers (empty on a new account).

## Run the app

Do [first-time setup](#first-time-setup) once. After that you need **two terminals**, both left open. Commands are for Windows PowerShell; see also [macOS and Linux](#macos-and-linux). Each block starts in the project folder (the one that holds `backend` and `frontend`). You do not need to activate the virtual environment.

**Terminal 1: backend (API)**

```powershell
cd backend
.venv\Scripts\python.exe -m uvicorn main:app --reload --port 9000
```

Wait for `Application startup complete.` If it instead ends with `only one usage of each socket address`, port 9000 is already in use (see [Troubleshooting](#troubleshooting)).

**Terminal 2: frontend (website)**

```powershell
cd frontend
npm run dev
```

Wait for the `http://localhost:5173` line, then open it. If PowerShell says `npm.ps1 cannot be loaded`, type `npm.cmd run dev` instead.

| What | URL |
|---|---|
| Website (navigation bar from the database) | http://localhost:5173 |
| Register a visitor account / My account | http://localhost:5173/register, http://localhost:5173/account |
| Website pages | `/about-us`, `/car`, `/tour`, `/book-now`, `/request-a-quote`, and the address of every active menu (for example `/shimla`) |
| Admin dashboard (menu management) | http://localhost:5173/admin |
| Content Management (website text and images) | http://localhost:5173/admin/content |
| Users and roles | http://localhost:5173/admin/users |
| Enquiries from the website | http://localhost:5173/admin/enquiries |
| Customer manager | http://localhost:5173/customers |
| API docs (Swagger) | http://localhost:9000/docs |
| Health check | http://localhost:9000/health |

Use `localhost` for the app, not `127.0.0.1`. In the health check, `"dynamodb": "connected"` means AWS is connected (the region, table and bucket names, and the name of an AWS error, are shown only to a signed-in administrator of the default tenant; everybody else gets just `status` and `dynamodb`).

Which address is a page: the built-in pages above, plus the address of any **active** menu (it opens a destination page with Book and Quote buttons). Anything else shows "Page not found" with the navigation intact. Change a menu's address in `/admin` and the website follows within seconds.

**To stop:** press `Ctrl+C` in each terminal.

> The app works on **live AWS data**. Adding, editing and deleting in the UI changes your real table and bucket. To try it safely, use [demo mode](#demo-mode-no-aws).

## Demo mode (no AWS)

Runs the app on a temporary in-memory copy of AWS. No account or setup of `.env` is needed, only the installed packages. It starts with two sample customers and the website's menus (with the `Location` and `Car` dropdowns), and everything is lost when you stop it. Uploaded photos are saved but not displayed. Sign in with user `test-admin` and the **random password printed in Terminal 1** on start (`Demo administrator -> user: test-admin   password: ...`). It changes every start; set `E2E_ADMIN_PASSWORD` to choose one.

**Terminal 1**

```powershell
cd backend
.venv\Scripts\python.exe tests\e2e_server.py --port 9300 --origin http://localhost:5199
```

**Terminal 2**

```powershell
cd frontend
$env:VITE_API_BASE_URL = "http://127.0.0.1:9300"
npm run dev -- --port 5199 --strictPort
```

Then open http://localhost:5199 (website), http://localhost:5199/admin or http://localhost:5199/customers. Terminal 1 prints the demo password and then stays quiet; a deprecation warning there is harmless.

**Forgot Password in demo mode:** no email leaves the computer. The demo server keeps the "sent" emails in memory, and the code of the newest email to an address is at `http://127.0.0.1:9300/__test__/mailbox?to=` followed by the address. The wait before a new code is 3 seconds there instead of a minute.

If port 9300 or 5199 is already in use, another demo or test run is still open. Stop it, or use two other ports: change `--port` in both terminals, `--origin` in Terminal 1 and `VITE_API_BASE_URL` in Terminal 2 to match.

The variable stays set in that terminal, so close it (or run `Remove-Item Env:VITE_API_BASE_URL`) before you next run the app on your real data.

## Who can use the app

Two layers protect the app.

**1. Administrator sign-in.** All customer routes (`/customers...`), all menu changes, inactive menus, enquiry reading and the detailed health check need a signed-in administrator's token. Without one they answer `401`. The public website pages, the active menus, the enquiry form and the Register form (both rate limited) are the only open routes.

**Accounts and roles.** Anyone can make an account on the website's **Register** page (username, email, password of 12 to 128 characters; the link sits beside Login, and the Login card has a Register tab). A new account gets the role `user`. Accounts sign in on the same card with the username or the email, and land on **My account** (`/account`). What an account may do depends on its roles, which an administrator manages on `/admin/users`:

| Role | May |
|---|---|
| `admin` | everything: menus and submenus, users and roles, enquiries, customers |
| `user` | sign in, see **My account**, use the public website. Every administrator route answers `403` |

The roles are checked **on the server at every request** (the token only names the account), so giving or taking away a role, or disabling an account, takes effect at once, without a new sign-in. The server never lets an administrator remove their own `admin` role. The administrator made with `set_admin.py` (below) is kept exactly as before: it signs in the same way, always has full access, is not stored in `Users`, and is how you make the first administrator account: register an account, sign in as that administrator, open `/admin/users` and give it the `admin` role.

Passwords are stored only as salted PBKDF2-SHA256 hashes. A username and an email can each belong to one account (compared without capitals; the server enforces it atomically). Registering tells a stranger that an email or username is taken, so it is rate limited to 10 per 10 minutes. An administrator can deactivate and activate accounts on the Users page. Forgot Password (an emailed 6-digit code; it needs Amazon SES, see [Step 9](#step-9-email-for-forgot-password-optional)) lets a person set a new password. There is no email check at registration and no account removal page yet; accounts are removed in the DynamoDB console. See [Administrator sign-in](#step-8-administrator-sign-in-one-time).

**The navigation bar when signed in.** On the public website the menus that lead to sign-in or registration (`/admin`, `/register`) are replaced by the account's username with a dropdown: **My Profile** (`/account`), **Admin Dashboard** (administrators only) and **Logout**. The sign-in is kept for the browser tab: it survives moving between pages and refreshing, but a new tab starts signed out, and it ends after `AUTH_TOKEN_TTL_MINUTES`.

**2. This computer only.** The API also only answers the computer it runs on. Every request is refused with `403` unless:

- it comes from this computer (`localhost`, `127.0.0.1` or `::1`) and carries no proxy headers,
- it is addressed to this computer by one of those names (this stops a website that points its own domain at your computer), and
- if a web page sent it, the page is the app (`FRONTEND_ORIGINS`) or the API's own docs page.

These checks cannot be switched off by accident: the only way is the deliberate `PUBLIC_DEPLOYMENT=1` setting of a [hosted deployment](#hosted-deployment-vercel-optional), which you must not use on your own computer. They do **not** protect you against:

- other programs, or other people signed in to this computer: they can read `backend\.env`,
- a proxy, tunnel or port forward that makes outside requests look local (for example SSH port forwarding). Do not set one up.

Before you use it from another computer or online, you also need HTTPS. Sign-outs, the lock-out and the enquiry and register rate limits are stored in DynamoDB, so they are shared between backend processes and survive restarts.

Image links are temporary private S3 links. Anyone who is given one can open that image until it expires (12 hours by default).

## macOS and Linux

The same steps in `bash` form (the author ran only the Windows versions). Start in the project folder.

```bash
# Backend (first terminal)
cd backend
python3 -m venv .venv
source .venv/bin/activate                    # or call .venv/bin/python directly
pip install -r requirements.txt
[ -f .env ] || cp .env.example .env          # then edit .env (Step 4)
python create_resources.py                   # one time (Step 5)
python seed_menus.py                         # one time (Step 6)
python seed_content.py --apply               # one time (Step 7)
python seed_listings.py --apply
python set_admin.py                          # one time (Step 8)
uvicorn main:app --reload --port 9000

# Frontend (second terminal, from the project folder)
cd frontend
npm install
[ -f .env.local ] || echo "VITE_API_BASE_URL=http://localhost:9000" > .env.local
npm run dev
```

AWS keys go in `~/.aws/credentials` (`aws configure --profile customer-management` writes it).

**Demo mode** (no AWS), two terminals:

```bash
# Terminal 1
cd backend
.venv/bin/python tests/e2e_server.py --port 9300 --origin http://localhost:5199
# Terminal 2
cd frontend
VITE_API_BASE_URL=http://127.0.0.1:9300 npm run dev -- --port 5199 --strictPort
```

**Tests:** `cd backend && .venv/bin/python -m pytest tests`, and in `frontend`: `npm test`, `npx playwright install chromium` once, then `npm run test:e2e`.

## See your data in the AWS console

1. Find the account number the app uses (this only reads). Run it in the project folder, with the profile name from `backend\.env`:

   ```powershell
   backend\.venv\Scripts\python.exe -c "import boto3; print(boto3.Session(profile_name='customer-management').client('sts').get_caller_identity()['Account'])"
   ```

2. Sign in to the [AWS console](https://console.aws.amazon.com/) with that account.
3. At the top right, choose the region from `AWS_REGION` in `backend\.env`. If the region is not listed or shows as restricted, open the console's **Unified Settings** > **Account settings** > **Visible Regions** > **Edit**, tick it and save. This changes only what the console shows.
4. **DynamoDB** > **Tables** lists `Customers`, `Menus`, `Inquiries`, `Users`, `Roles`, `UserRoles` and `SiteContent`; **Explore items** shows the records. **S3** > **Buckets** holds the photos.

`Users` also holds internal items (`claim#`, `revoked#`, `lockout#`, `ratelimit#`) that are not accounts; leave them. Editing or deleting anything in the console changes the live app at once.

## Configuration

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `AWS_REGION` | `us-east-1` | Region of the tables and bucket. The app takes its region from this line, not from the AWS profile |
| `AWS_PROFILE` | none | Profile in `~/.aws/credentials` |
| `DYNAMODB_TABLE` | `Customers` | Table name (partition key `id`) |
| `INQUIRIES_TABLE` | `Inquiries` | Enquiries table (partition key `tenant_id`, sort key `inquiry_id`) |
| `USERS_TABLE` | `Users` | Accounts (partition key `user_id`; also holds one small "claim" item per email and username, which keeps them unique) |
| `ROLES_TABLE` | `Roles` | Roles (partition key `role_id`) |
| `USER_ROLES_TABLE` | `UserRoles` | Which account has which role (partition key `user_id`, sort key `role_id`, so one role cannot be given twice) |
| `MENUS_TABLE` | `Menus` | Menus table (partition key `tenant_id`, sort key `menu_id`) |
| `CONTENT_TABLE` | `SiteContent` | Website content and image records (partition key `tenant_id`, sort key `content_id`) |
| `DEFAULT_TENANT_ID` | `default` | Tenant whose menus the website shows, and the tenant administrators manage |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `AUTH_SECRET` | none | Set by `set_admin.py`; never edit by hand |
| `AUTH_TOKEN_TTL_MINUTES` | `60` | How long a sign-in lasts |
| `S3_BUCKET` | none | Private bucket for images |
| `EMAIL_SENDER` | none | Sender of the password-reset email: an address or domain verified in Amazon SES, for example `SS Home Stay <no-reply@example.com>`. Without it Forgot Password answers "not set up" |
| `SES_REGION` | the value of `AWS_REGION` | Region whose Amazon SES holds that verified sender |
| `SES_CONFIGURATION_SET` | none | Optional SES configuration set (delivery metrics) |
| `SITE_NAME` | `SS Home Stay` | Name used in the email's subject and text |
| `FRONTEND_ORIGINS` | `http://localhost:5173,http://localhost:3000` | Addresses allowed to call the API |
| `MAX_IMAGE_SIZE_MB` | `5` | Upload size limit |
| `PRESIGN_EXPIRY_SECONDS` | `43200` | Lifetime of image links (12 hours) |
| `PUBLIC_DEPLOYMENT` | off | Only for a [hosted deployment](#hosted-deployment-vercel-optional): `1` turns off the "this computer only" check. Never set it on your own computer |
| `APP_AWS_REGION`, `APP_AWS_ACCESS_KEY_ID`, `APP_AWS_SECRET_ACCESS_KEY` | none | Hosted deployments only (Vercel reserves the `AWS_` names). They win over `AWS_REGION` and the `AWS_` key variables. Not needed locally |

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | Backend address |

`VITE_` values are built into the browser code, so never put a password or key in them.

Restart a server after changing its environment file. Restart the backend after changing the keys in `~/.aws/credentials` too: it loads them once.

## Tests and build

None of these touch your AWS data, except `webapp_test.py` when it is pointed at your real app. The backend tests never read `backend/.env` and never reach AWS (they use a mock AWS with fake keys and refuse any connection that leaves the computer), so a new developer can run them with no AWS account. Each block starts in the project folder.

**Backend tests**

```powershell
cd backend
.venv\Scripts\python.exe -m pytest tests
```

The backend tests cover the customer, menu, submenu, enquiry, account and role APIs (CRUD, validation, tenants, registration, sign-in, password hashing, role assignment, live role checks, token revocation, lockout, rate limit, security headers, route protection) on a mock AWS (moto). The whole suite is slow (it can take more than an hour); run a single file to be quicker, for example `.venv\Scripts\python.exe -m pytest tests\test_submenus.py`. The test administrator's password is random for each run.

**Frontend tests and production build**

```powershell
cd frontend
npm test
npm run build       # output in frontend\dist
```

`npm test` runs 12 test files (368 tests) in about half a minute, with no servers and no AWS.

**Preview the production build**

```powershell
cd frontend
npm run preview     # http://localhost:4173
```

The API refuses the preview page until you add its address in `backend\.env` and restart the backend:

```ini
FRONTEND_ORIGINS=http://localhost:5173,http://localhost:4173
```

**End-to-end tests (Playwright)**

```powershell
cd frontend
npx playwright install chromium    # one time
npm run test:e2e
npx playwright show-report         # optional, after a run; Ctrl+C to close
```

The tests start their own servers on a mock AWS, on ports 9300 and 5199, so stop [demo mode](#demo-mode-no-aws) first. They run in desktop and mobile Chrome and are in `frontend/e2e` (`menus.spec.js`: navigation, sign-in and menu management; `submenus.spec.js`: dropdown, submenu management, users and roles; `register.spec.js`: Register and visitor accounts; `navigation.spec.js`: every menu opens a real page, 404s, Book Now and Quote flows; `customer-access.spec.js`: the customer manager's sign-in gate and API protection; `customers.spec.js`, `customer-id.spec.js`, `images.spec.js` and `list.spec.js`: the customer form, IDs, photos, search and paging; `fixes.spec.js`: past bugs; `forgot-password.spec.js`: Forgot Password end to end; `account.spec.js`: the signed-in account in the navigation bar; `content.spec.js`: Content Management from draft to publish; `categories.spec.js`: cars by subcategory and places by city; `location.spec.js`: the Location and destination pages). That is 306 tests in 15 files (each runs in both browsers). A full run takes a few minutes. They use the Python in `backend\.venv`; set `E2E_PYTHON` to use another.

**Browser test of a running app**

`webapp_test.py` drives the real UI. It signs in through the login form (it asks for the administrator's password, or reads `E2E_ADMIN_PASSWORD`; `E2E_ADMIN_USER` defaults to `admin`), then changes and deletes only the customers it creates in that run. Install Playwright for Python once:

```powershell
python -m pip install playwright
python -m playwright install chromium
```

With the app [running](#run-the-app) (this writes to your real AWS, then removes what it wrote):

```powershell
python webapp_test.py
```

Or, with [demo mode](#demo-mode-no-aws) running (no AWS):

```powershell
$env:E2E_UI = "http://localhost:5199"
$env:E2E_API = "http://127.0.0.1:9300"
$env:E2E_ADMIN_USER = "test-admin"          # the password is the one printed by demo mode
python webapp_test.py
Remove-Item Env:E2E_UI, Env:E2E_API, Env:E2E_ADMIN_USER
```

## API

### Sign-in, users and roles

| Method | Path | Who | Body | Success |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | anyone | JSON `username` (3 to 32 letters, digits, `.` `_` `-`), `email`, `password` (12 to 128 characters) | `201` with `{ username, email, message }`; `409` if the username or email has an account; limited to 10 per 10 minutes |
| `POST` | `/api/auth/login` | anyone | JSON `username` (a username, an email, or the administrator's username), `password` | `{ access_token, token_type, expires_in, username, name, role, roles, tenant_id }`; `role` is `admin` or `user` |
| `POST` | `/api/auth/password-reset/request` | anyone | JSON `email` | `202` with `{ message, expires_in: 300, resend_after: 60 }`, the same whether or not the email has an account. The code is emailed *before* the answer, so `202` means Amazon SES accepted the message. `429` too many asks (1 per email per minute, 5 per email per hour, 10 per computer per 10 minutes); `503` email not set up, or SES refused the message (the cause is in the server log; a code nobody received is removed) |
| `POST` | `/api/auth/password-reset/verify` | anyone | JSON `email`, `code` (6 digits) | `{ reset_token, expires_in: 600 }`; `400` (always the same answer) for a wrong, expired, used or locked code or an unknown email; `422` a code that is not 6 digits; `429` too many tries |
| `POST` | `/api/auth/password-reset/confirm` | anyone | JSON `email`, `reset_token`, `new_password`, `confirm_password` | `200`; the password is changed and every earlier sign-in of the account ends; `400` token wrong, expired or used; `422` weak or non-matching password (only for a valid token) |
| `POST` | `/api/auth/logout` | anyone signed in | none | `204`; the token stops working at once |
| `GET` | `/api/auth/me` | anyone signed in | none | `{ user_id, username, email, role, roles, tenant_id }` (current roles, read from the database) |
| `GET` | `/api/users` | administrator | none | the accounts of the tenant with their `roles`, never a password hash |
| `GET` | `/api/roles` | administrator | none | the roles (`role_id`, `role_name`, `description`, `created_at`) |
| `POST` | `/api/users/{user_id}/roles` | administrator | JSON `role_id` | `201` with the user; `404` unknown user or role; `409` already has it |
| `DELETE` | `/api/users/{user_id}/roles/{role_id}` | administrator | none | `204`; `409` when it would remove your own `admin` role |
| `PUT` | `/api/users/{user_id}/status` | administrator | JSON `status`: `active` or `disabled` | the user; `404` unknown user; `409` for your own account or the last active administrator; `422` any other status. Deactivating ends the account's open sessions at once, and they stay closed after it is activated again |

### Menus and submenus

| Method | Path | Who | Body | Success |
|---|---|---|---|---|
| `GET` | `/api/menus` | visitor: active menus only, and a submenu only while its parent is active. Administrator (token sent): all menus | none | array in tree order: each main menu, then its submenus |
| `GET` | `/api/menus/{menu_id}` | visitor: only if public. Administrator: any | none | the menu |
| `POST` | `/api/menus` | administrator | JSON `menu_name`, `menu_url`, optional `parent_menu_id`, `display_order`, `status`, `style` | `201` with the menu |
| `PUT` | `/api/menus/{menu_id}` | administrator | JSON, any of those fields (`"parent_menu_id": null` makes a submenu a main menu again) | the updated menu |
| `DELETE` | `/api/menus/{menu_id}` | administrator | optional `?cascade=true` | `204`; `409` if it has submenus and `cascade` is not set |

A token goes in the `Authorization: Bearer <token>` header. A bad or expired token is `401` (it is never treated as "no token"); a valid token for an account that does not hold the `admin` role is `403`. Five wrong passwords for one account lock it for five minutes (`429`); the tries are counted before the password is checked, so parallel guesses cannot get past the limit, and a username and its email share one count.

**Menu fields**

| Field | Rules |
|---|---|
| `menu_id` | Generated. |
| `tenant_id` | Taken from the administrator's token, never from the request. Users, roles assigned and menus are only ever read and changed inside that tenant. |
| `parent_menu_id` | The `menu_id` of the main menu this is a submenu of, or `null` / left out for a main menu. The parent must exist in the same tenant, must not be the menu itself or one of its own submenus (no cycles), and must itself be a main menu: two levels are allowed (`MAX_MENU_DEPTH` in `models.py`; the checks already walk the whole chain, so a deeper menu is a one-number change). Errors are `422`. |
| `menu_name` | 1 to 60 printable characters. |
| `menu_url` | A route starting with `/` (for example `/about-us`) or a full `http://` or `https://` address. Nothing else is accepted, so a menu cannot carry a `javascript:` link. Up to 500 characters. |
| `display_order` | Whole number 0 to 9999; smaller comes first, among the menus with the same parent. Left out on create, the menu goes last among its siblings. |
| `status` | `active` (default) or `inactive`. Inactive menus are hidden from visitors, and so are all the submenus of an inactive menu. |
| `style` | `link` (default), `primary` (dark button) or `accent` (orange button): how the website draws it. |
| `created_at`, `updated_at` | UTC time, set by the server. |

### Enquiries (Book Now and Request a Quote)

| Method | Path | Who | Body | Success |
|---|---|---|---|---|
| `POST` | `/api/inquiries` | anyone (20 per 10 minutes in total, counted for this computer) | JSON `kind` (`booking` or `quote`), `name`, `email`, `phone`, `destination`, `service`, `check_in`, `check_out`, `guests`, `message`, hidden `website` (spam trap, must be empty) | `201` with a `reference` |
| `GET` | `/api/inquiries?status=new` (or `handled`) | administrator | none | array, newest first |
| `PUT` | `/api/inquiries/{id}` | administrator | JSON `status` (`new` or `handled`) | the enquiry |
| `DELETE` | `/api/inquiries/{id}` | administrator | none | `204` |

A booking needs check-in and check-out dates (not in the past, check-out after check-in). Dates may be at most two years ahead and a stay or period at most one year long. A quote needs a service (`stay`, `car` or `tour`).

### Website content and images

| Method | Path | Who | Body | Success |
|---|---|---|---|---|
| `GET` | `/api/content?section_name=&page_key=` | visitor: published, visible blocks only. Administrator (token sent): every block | none | array |
| `GET` | `/api/content/section/{name}` | as above | none | array |
| `GET` | `/api/content/{content_id}` | as above | none | the block |
| `GET` | `/api/content/preview?section_name=` | administrator | none | the page with its unpublished changes |
| `GET` | `/api/content/lookup?path=` | anyone | none | the published listing at that address, or `404` |
| `POST` | `/api/content` | administrator | JSON `section_name`, optional `page_key`, `section_type`, `title`, `subtitle`, `description`, `body`, `button_text`, `button_url`, `price`, `details`, `images`, `background_image_id`, `display_order`, `visible` | `201`, a draft |
| `PUT` | `/api/content/{content_id}` | administrator | JSON, any of those fields except `section_name` and `page_key` | the block |
| `DELETE` | `/api/content/{content_id}?delete_images=true` | administrator | none | `204`; with `delete_images`, its pictures that nothing else uses go too |
| `PUT` | `/api/content/{content_id}/visibility` | administrator | JSON `visible` | the block |
| `PUT` | `/api/content/order` | administrator | JSON `ids`, every block of one page | array in the new order |
| `POST` | `/api/content/{content_id}/publish` (or `/unpublish`) | administrator | none | the block |
| `POST` | `/api/content/publish` | administrator | JSON `section_name`, `page_key` | `{"published": n}` |
| `GET` `POST` | `/api/images` | administrator | upload: multipart `image`, `alt` | the library / `201` with the image |
| `PUT` `DELETE` | `/api/images/{image_id}` | administrator | multipart `image` and/or `alt` | the image / `204`; `409` while content uses it |

`section_name` is `home`, `about`, `location`, `car`, `tour`, `services`, `book` or `quote`. `page_key` is empty for the section's main page, or the `menu_id` of a menu for that menu's own page. `section_type` is `hero` (page heading), `text`, `banner`, `card` or `item` (a listing).

A **listing** (`section_type: item`, in `location`, `car`, `tour` or `services`) also takes `slug`, `custom_url`, `attributes` (location: `address`; car: `category`, `seats`, `availability`; tour: `destination`, `duration`) and `in_menu`. Its first image is the main one; the rest are the gallery. `GET /api/content` accepts `limit` (1-100) and `offset`, and sends the total in `X-Total-Count`.

### Customers

| Method | Path | Body | Success |
|---|---|---|---|
| `POST` | `/customers` | multipart: `name`, `email`, `mobile`, optional `id` and `image` | `201` with the customer |
| `GET` | `/customers` | none (`limit`, `next_token` as query) | `{ "customers": [...], "next_token": ... }` |
| `GET` | `/customers/{id}` | none | the customer |
| `PUT` | `/customers/{id}` | multipart: any of `name`, `email`, `mobile`, `image` | the updated customer |
| `DELETE` | `/customers/{id}` | none | `204`, removes the record and image |
| `GET` | `/health` | none: only `status` and `dynamodb` (`connected`, `error` or `no-credentials`). An administrator of the default tenant also gets `config` (non-secret settings) and the name of an AWS error | DynamoDB status |

The customer routes need an administrator token (`Authorization: Bearer ...`) and answer this computer only. The `Customers` table has no tenant key, so customers are **single-tenant by design** (changing the key would need a migration of live data): only an administrator of the default tenant (`DEFAULT_TENANT_ID`) may use these routes, and an administrator of any other tenant gets `403`. A customer id that cannot exist (wrong characters, too long) is `404`, and so is a menu, enquiry, user or role id in the address that could never exist (letters, digits, `-` and `_`, up to 64 characters), without a request to AWS. Their responses are sent with `Cache-Control: no-store`.

**Rules:**

- ID: optional. Letters, digits, `-` and `_`, up to 64 characters, and not already in use (capitals matter). Left empty, one is generated. It cannot be changed later.
- Name: 1 to 200 characters.
- Email: a valid address.
- Mobile: 7 to 15 digits, up to 20 characters. Digits, spaces, `.`, `-`, `(`, `)` and a leading `+` are allowed.
- Image: JPEG, PNG, WebP or GIF, up to 5 MB.

**Errors:**

| Code | Meaning |
|---|---|
| `400` | Bad `next_token` |
| `401` | No token, a bad, expired or signed-out token, or a wrong username or password |
| `403` | The request did not come from this computer, or came from another website; or a token without the administrator role (a visitor's token opens none of the customer, menu or enquiry routes) |
| `404` | Customer or menu not found |
| `429` | Too many wrong passwords, or too many registrations |
| `503` | Administrator sign-in not set up yet (`set_admin.py`) |
| `409` | The ID is already in use, or someone else changed the customer at the same time |
| `413` | Upload too large |
| `415` | Unsupported image |
| `422` | Invalid field |
| `502` | AWS request failed |

## Troubleshooting

Look at **Terminal 1** (the backend) first: it logs the real cause of every `502`.

### Setup and start-up

| Problem | Cause and fix |
|---|---|
| `python` is not recognized (Windows) | Install Python from python.org and tick **Add python.exe to PATH**, or use `py -3` instead of `python` |
| `ModuleNotFoundError: No module named 'fastapi'` (or `boto3`, `dotenv`...) | You ran the system Python instead of the virtual environment's. Use `.venv\Scripts\python.exe ...` from the `backend` folder, and check Step 2 finished without errors |
| `No module named 'main'` / `Error loading ASGI app` | `uvicorn` must be started **inside the `backend` folder** (`cd backend`) |
| `Activate.ps1 cannot be loaded because running scripts is disabled` | You do not need to activate the environment. Or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once |
| `npm.ps1 cannot be loaded` | Type `npm.cmd` and `npx.cmd` instead of `npm` and `npx` |
| `Unsupported engine` / `vitest` or `vite` will not start | Node.js is too old or an unsupported version. See [Prerequisites](#prerequisites) (Node 23 and 25 cannot run `npm test`) |
| `[Errno 10048] ... only one usage of each socket address` (macOS and Linux: `address already in use`) | Port 9000 is taken, often by an earlier backend still running. Close it, or start on another port and set `VITE_API_BASE_URL` to match |
| The frontend starts on `5174` instead of `5173` | Port 5173 was busy. Close the other program and run `npm run dev` again: the backend only accepts the addresses in `FRONTEND_ORIGINS` |
| Build error `Could not resolve "../../assets/....jpg"` | The pictures in `frontend/src/assets` were not committed (an older `.gitignore` ignored `*.jpg`). The repository owner must commit them; see [Putting the project on GitHub](#putting-the-project-on-github-for-the-project-owner) |

### AWS and data

| Problem | Cause and fix |
|---|---|
| `/health` shows `"dynamodb": "no-credentials"`, or pages show `502` "Could not reach AWS" and Terminal 1 says `The config profile (...) could not be found` | `AWS_PROFILE` in `backend\.env` does not match a profile in `~/.aws/credentials`, or the credentials file is not where boto3 looks (`C:\Users\<you>\.aws\credentials`). Check with `aws sts get-caller-identity --profile <name>`. Restart the backend after changing the credentials: it loads them once |
| `/health` shows `"dynamodb": "error"` | The `Customers` table is missing, in another region, or your AWS user may not read it. Terminal 1 logs `Health check could not reach DynamoDB:` followed by the error's name |
| `502` "DynamoDB table not found. Run create_resources.py to create it." | You skipped Step 5, or `AWS_REGION` is not the region the tables are in, or a table name in `.env` differs |
| `502` "AWS access denied for this operation (check IAM permissions)." | The IAM user lacks a permission from [Step 3](#step-3-aws-account-iam-user-and-the-aws-cli) / [Step 5](#step-5-create-the-aws-resources-one-time). Terminal 1 names the operation |
| `502` "S3 bucket does not exist." | `S3_BUCKET` is wrong or the bucket is in another region. Run `create_resources.py --bucket` |
| `create_resources.py` says `Cannot check S3 bucket '...' (403)` | S3 bucket names are global. Someone else owns that name, or you may not read it. Nothing was created. Choose another `S3_BUCKET` |
| `create_resources.py` fails with an `AccessDenied` error | Your IAM user may not create tables or buckets (see the extra permissions in Step 3). Ask an AWS administrator to run it |
| Photos are saved but do not show | The image links are temporary (12 hours by default, `PRESIGN_EXPIRY_SECONDS`) and are made again on every page load; reload. If it persists, check the bucket's region matches `AWS_REGION` |
| An upload says too large (`413`) or unsupported (`415`) | Images must be JPEG, PNG, WebP or GIF and at most `MAX_IMAGE_SIZE_MB` (5 by default) |
| `The SSO session associated with this profile has expired` | Only for SSO profiles: `aws sso login --profile <name>`, then restart the backend |

### Sign-in and browser

| Problem | Cause and fix |
|---|---|
| "This app only accepts requests from the computer it runs on" (`403`) | Open the app at `http://localhost:5173`, not by the computer's name, `127.0.0.1` or network address, and without a proxy or tunnel |
| "This website is not allowed to use the app" (`403`) | The address in the browser must be listed in `FRONTEND_ORIGINS` in `backend\.env`. Restart the backend after editing |
| "Cannot reach the server. Is the backend running?" | Backend not running, or its port differs from `VITE_API_BASE_URL` in `frontend\.env.local` (default there is 8000 when the file is missing). Restart the frontend after editing it |
| Sign-in answers `503` | The administrator sign-in is not set up: run `set_admin.py` ([Step 8](#step-8-administrator-sign-in-one-time)) and restart the backend |
| Sign-in answers `401` | Wrong username or password. Five wrong passwords lock the account for five minutes (`429`) |
| A new account has no access to `/admin` (`403`) | By design: new accounts only get the `user` role. Sign in as the `.env` administrator and give the account the `admin` role on `/admin/users` |
| Forgot Password says the feature is not set up | `EMAIL_SENDER` is not set. See [Step 9](#step-9-email-for-forgot-password-optional) |
| Forgot Password answers `503` or no email arrives | The sender is not verified in SES, or the SES account is still in the sandbox and the recipient is not verified, or `SES_REGION` is wrong. Terminal 1 logs SES's reason |
| Old design still showing | Hard refresh with `Ctrl+F5` |
| An old record cannot be saved | Its mobile number may contain letters; correct it while editing |

### Tests and demo mode

| Problem | Cause and fix |
|---|---|
| `npx playwright test` says the browser executable does not exist | Run `npx playwright install chromium` once |
| Playwright or demo mode: port 9300 or 5199 already in use | Another demo or test run is still open. Stop it first |
| The website shows "Cannot reach the server" after demo mode | The `VITE_API_BASE_URL` variable of the demo is still set in that PowerShell window. Close it or `Remove-Item Env:VITE_API_BASE_URL` |
| `pytest` is very slow | It is: the whole suite can take over an hour. Run one file, for example `.venv\Scripts\python.exe -m pytest tests\test_access.py` (about a minute) |
| With `npx.cmd playwright test -g "some words"` Git Bash complains about `C:\Program` | Use a single word as the filter |

## Managing the website's content

Sign in on `/admin` and choose **Content Management**. There are eight sections: Home, About Us, Location, Car, Tour, Services, Book Now and Request a Quote.

- **Location, Car, Tour and Services** open on their **listings**, shown as cards: add, search, filter by status, edit, preview, publish, deactivate, reorder and delete. Each listing has a main image and gallery, short and full description, features, price, its own fields, and its own page (`/locations/name`, `/cars/name`, `/tours/name`, `/services/name`, or a custom URL).
- A published listing with "Show in the menu" ticked has its own entry under Location or Car, which follows its name, address and active state. Deleting the listing removes the entry, and by default the pictures nothing else uses.
- A page is made of **blocks** (under **Page content** in those four sections): a *page heading* (title, introduction, main pictures; on the home page, the picture slideshow), *text and images*, *promotional banners* and *cards* (featured properties, tour packages, services).
- **Save draft** changes nothing on the website. **Preview** shows the page with your drafts. **Publish** puts it live; **Unpublish** takes it off again.
- **Hide/Show, reordering and Delete act at once**, without publishing.
- A page with nothing published shows the text built into the website.
- On a listing's page, blocks added under Page content appear below the listing; its name, pictures and text are edited with the listing. A menu page without a listing can be renamed or deleted there, which changes the navigation bar.
- **Services** needs a menu that leads to `/services`; the section offers a button that adds it.
- **Image library:** pictures are kept in the private S3 bucket under `site/`. A picture that content uses cannot be deleted. **Replace changes the picture everywhere at once**, published pages included.
- Longer text accepts `## Heading`, `- list`, `1. list`, `**bold**`, `*italic*` and `[link](/book-now)`. HTML is shown as plain text.

## Things that are specific to the original computer

The app was developed and run on one Windows laptop. These are the things a clone does **not** bring with it, and that you must supply yourself. None of them is in the repository, on purpose.

| What | Where it lives on the original computer | What you do |
|---|---|---|
| AWS credentials | `C:\Users\<owner>\.aws\credentials`, profile name in `AWS_PROFILE` | Make your own IAM user, key and profile ([Step 3](#step-3-aws-account-iam-user-and-the-aws-cli)) |
| Backend settings | `backend\.env` (git-ignored) | Copy `backend\.env.example` and fill it ([Step 4](#step-4-backend-environment-file-backendenv)) |
| Administrator sign-in | `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `AUTH_SECRET` inside that `.env` | Run `set_admin.py` and choose your own password ([Step 8](#step-8-administrator-sign-in-one-time)) |
| Frontend setting | `frontend\.env.local` (git-ignored) | Create it ([Step 10](#step-10-frontend)) |
| AWS data | DynamoDB tables and an S3 bucket **in the owner's AWS account and region**, with the owner's real customers, accounts and photos | Create your own with `create_resources.py` and the seed scripts. Your copy starts empty |
| S3 bucket name | S3 names are unique worldwide, so the owner's name is taken | Choose your own `S3_BUCKET` |
| Email sender | An address or domain verified in the owner's Amazon SES, `EMAIL_SENDER` | Optional: verify your own in SES or leave Forgot Password unconfigured |
| Python packages and Node modules | `backend\.venv`, `frontend\node_modules` (git-ignored) | Rebuilt by Steps 2 and 10. Never copy them between computers |
| Built website | `frontend\dist` (git-ignored) | Made by `npm run build` when you need it |
| Test and backup leftovers | `backend\.pytest_cache`, `frontend\playwright-report`, `frontend\test-results`, `backend\menus-backup-*.json` (git-ignored) | Nothing |

There are no absolute paths from the owner's computer in the source code. The only per-computer addresses are the ports: the backend on **9000** (chosen in the start command; the code's own default is 8000), the website on **5173**, and the demo and test servers on **9300** and **5199**.

The commands in this README are for Windows PowerShell and have only been run on Windows. No source file contains a path from the owner's computer, and the Playwright configuration picks `.venv/bin/python` automatically on macOS and Linux.

## Hosted deployment (Vercel, optional)

You do **not** need this to run the app on your computer. It exists only if the project is later put on Vercel. **At the time of writing it has been prepared but not deployed.**

The API refuses every request that does not come from the same computer or that arrives through a proxy, and a host such as Vercel always adds proxy headers. So a hosted copy needs an explicit opt-in:

- `PUBLIC_DEPLOYMENT=1` turns off only the "this computer only" check in `backend/access.py`. The "request must come from the app" check stays on, and every other protection (sign-in, roles, lock-out, rate limits) is unchanged. It is **off by default** and must never be set on your own computer. With it on, the administrator sign-in is reachable from the internet and the app works on the real AWS data it is pointed at. Use a strong administrator password, and see the first bullet of [Security notes](#security-notes).
- `APP_AWS_REGION`, `APP_AWS_ACCESS_KEY_ID` and `APP_AWS_SECRET_ACCESS_KEY` replace `AWS_REGION` and the AWS key variables, because Vercel reserves those names. They win when set and are not needed locally.
- `MAX_IMAGE_SIZE_MB=4`: Vercel functions accept request bodies of about 4.5 MB.

Files for it (all at the project folder): `vercel.json` (build, `/_api` rewrite), `api/index.py` (serves `backend/main.py` under `/_api`, because the site's own pages `/customers` and `/admin` share names with API routes), `requirements.txt` (runtime packages only, **not** the one to use for local setup), `.vercelignore` (keeps `.env` files, the virtual environment and tests out of the upload). The website is built with `VITE_API_BASE_URL=/_api`. `deploy.env.local` is a git-ignored template of the Vercel environment variables.

## Putting the project on GitHub (for the project owner)

The project folder is not a Git repository yet. The `.gitignore` keeps `.env`, `.env.local`, `deploy.env.local`, `.venv`, `node_modules`, `dist`, test output and menu backups out, and lets the website's artwork in `frontend/src/assets/` (`.jpg` and `.webp`) through. (Before this was fixed, `*.jpg` was ignored, so a clone would have had no pictures and the website would not have built.)

```powershell
git init -b main
git add .
git status
```

**Read the `git status` list before you commit.** It must not show `backend/.env`, `frontend/.env.local`, `deploy.env.local`, `.venv`, `node_modules` or any file with a key in it. It should show `frontend/src/assets/*.jpg`. If a secret was ever committed, creating a new AWS access key and deleting the old one is the only safe fix (deleting the file from Git does not remove it from history). Then:

```powershell
git commit -m "Initial commit"
git remote add origin https://github.com/<owner>/<repository>.git
git push -u origin main
```

Create the GitHub repository as **Private** and add your team leader as a collaborator. `redesign-backup-2026-12-22/` is an old snapshot of the redesign (about 1 MB, and it holds no `.env` file): it is not needed to run the app, and you can add `redesign-backup-2026-12-22/` to `.gitignore` before the first commit if you do not want it in the repository.

Then give your team leader three things in a safe channel (not in the repository): the repository address, the AWS arrangement from [Step 3](#step-3-aws-account-iam-user-and-the-aws-cli) (their own IAM user, or yours, with the region and names to use), and nothing else: each person makes their own `.env` and administrator password.

## Project layout

```
backend/
  .env.example             template for .env (copy it; .env itself is git-ignored)
  requirements.txt         backend packages (use this one for local setup)
  main.py                  API endpoints
  access.py                only this computer may use the API
  config.py                settings from environment variables
  models.py                request and response validation
  customer_service.py      customer create, read, update, delete
  menu_service.py          menus and submenus: create, read, update, delete, parent and cycle rules (DynamoDB Menus table)
  inquiry_service.py       website enquiries (DynamoDB Inquiries table)
  auth.py                  sign-in, tokens, live role checks (require_admin, require_account), logout, lockout
  auth_state.py            signed-out tokens and failed-login counts, kept in the Users table so a restart keeps them
  ratelimit.py             request limits for the public enquiry and register forms, counted in the Users table
  security_headers.py      nosniff, no-framing, no-store headers
  set_admin.py             creates, rotates or revokes the administrator's sign-in in .env
  seed_menus.py            loads the website's 12 menus once (or --add-register for older menus)
  content_api.py           website content and image routes
  content_service.py       drafts, publishing, ordering and the image library (DynamoDB SiteContent table, S3 site/ folder)
  content_models.py        content request and response validation
  email_service.py         sends email with Amazon SES (the reset code, the "password changed" notice)
  reset_service.py         Forgot Password: codes, reset tokens, attempts, the password change (Users table)
  reset_api.py             the three /api/auth/password-reset routes and their limits
  reset_models.py          their request and response validation
  seed_content.py          loads the website's current text into the content table once
  seed_listings.py         turns the Location and Car submenus into listings (preview, apply, undo)
  user_service.py          accounts, roles and role assignments (DynamoDB Users, Roles, UserRoles tables)
  s3_service.py            image upload, links, deletion
  database.py              AWS clients and error handling
  migrate_credentials.py   moves AWS keys out of .env
  create_resources.py      one-time AWS setup
  check_admin_login.py     PASS/FAIL check that the administrator can sign in to a running backend
  tests/                   pytest suite and mock-AWS server
frontend/
  e2e/                     Playwright tests
  src/
    Root.jsx               picks the page from the address: / website, /admin, /customers
    router.jsx             links and navigation without a page reload
    pages/                 SitePage (public website), AdminPage, CustomersPage (both behind sign-in)
    siteRoutes.js          which addresses are pages (built-in + active menus) and which are 404
    siteInfo.js            phone, email and WhatsApp link shown on every page
    components/site/       shared layout (header, footer, contact buttons), pages, enquiry forms
    components/admin/cms/  Content Management: sections, listings, content editor, image library
    sections.js            the managed parts of the website and which page belongs to which
    components/admin/      sign-in gate and navigation, menu tree and form, users and roles, enquiries, delete confirmation
    menuTree.js            builds the main menu / submenu tree from the flat list
    menuRoles.js           which menus the home page and footer offer
    auth.js                the signed-in administrator (this browser tab only)
    menuValidation.js      menu form rules (same as the server's)
    App.jsx                customer manager: page layout, data loading, notifications
    api.js                 calls to the backend
    validation.js          form and image rules
    displayId.js           short ID shown in the table
    components/            add/edit form, customer table
    __tests__/             frontend tests
    Icons.jsx              SVG icons and illustration
    index.css              styles
    assets/                the website's built-in pictures (.jpg) and artwork; must be committed
  unused/                  old background, no longer used (git-ignored, so not in a clone)
webapp_test.py             browser test
api/index.py               Vercel entry point (hosted deployment only)
vercel.json, .vercelignore, requirements.txt   hosted deployment only; not needed locally
redesign-backup-2026-12-22/   old snapshot of the redesign, not used by the app
```

## Security notes

- AWS credentials stay on the backend. The browser only receives short-lived image links.
- `.env` and `.env.local` are git-ignored. Never commit them.
- The bucket is versioned, so a deleted or replaced image stays as an older version until you remove it in S3 or add a lifecycle rule.
- The customer manager and its API need the administrator's sign-in; there are no default credentials. The app is still meant for local, private use; see [Who can use the app](#who-can-use-the-app). Do not put it online unless you accept the points in [Hosted deployment](#hosted-deployment-vercel-optional): with `PUBLIC_DEPLOYMENT=1` its administrator sign-in is reachable from the internet.
- Accounts without the `admin` role cannot reach any administrator route (tested for every route), roles are read from the database at every request, and the administrator's username cannot be registered. There is no email confirmation at registration. Forgot Password is described below. An administrator deactivates or activates an account on the Users page (after a confirmation). A deactivated account (`status` `disabled`) cannot sign in, every token it already holds stops working at once, and stays dead after the account is activated again (the account records the time before which no token counts). You cannot deactivate your own account, nor the last active administrator account (the administrator set up in `.env` is not an account and is not counted). Two administrators deactivating each other at the very same moment could still leave none; the `.env` administrator can always give the role to another account.
- Logging out revokes the token on the server, and the failed-login counts behind the lock-out are counted too. Both are stored in the `Users` table (items `revoked#<token id>` and `lockout#<hash of the name>`; no token and no name is stored, and they expire by themselves), so a restart does not undo a sign-out or reset a lock-out, and several backend processes agree. Every signed-in request reads one record to check the token was not signed out; if that read fails the request is refused (`503`) rather than trusted. If the failed-login record cannot be read or written, the in-memory count still locks the name. The enquiry (20 per 10 minutes) and register (10 per 10 minutes) limits per computer are stored there as well (item `ratelimit#<form>#<hash of the address>`, no address stored), each event recorded with one conditional write, so simultaneous requests cannot exceed the limit and a restart does not reset it. If the table cannot be used, the in-memory count limits instead (never unlimited).
- **Forgot Password.** The code is 6 digits from Python's `secrets`, valid 5 minutes, usable once, with at most 5 tries (counted by one atomic write *before* the code is compared, so parallel guesses cannot exceed it). Neither the code nor the reset token is stored: only an HMAC-SHA256 of each, keyed with `AUTH_SECRET`, which is not in the table, so a copy of the table cannot be used to work out a code. The record is one item `pwreset#<user id>` in the `Users` table (an account has at most one; asking for a new code replaces the old code and any token), with a `ttl` after which DynamoDB deletes it. `request` answers the same for known and unknown emails and sends after the answer; `verify` and `confirm` give one answer for every failure, and the token is checked before the password rules, so nothing tells an unregistered email from a registered one. A successful reset removes the record, ends every sign-in the account had and its lock-out, and emails the owner a notice. The limits are stored like the others. A disabled account and the administrator set up in `.env` (not an account) get nothing. One consequence to know: because the limit is per email, somebody who knows an address can use up its 5 asks an hour; they still cannot reset anything.
- The token is kept in `sessionStorage`; a cross-site scripting bug in the page could read it. The pages do not render user HTML (the content editor's formatting is turned into page elements, never into HTML), and responses carry `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` headers.
- Public site pages (About, destinations, Car, Tour) contain short factual draft text written for this project. Review and replace it with your own copy under Content Management.
- There is no separate SS Home Stay site: the site in `frontend` is the integration target. To use the menus on another site, read `GET /api/menus` for the navigation and `POST /api/inquiries` for the forms.
- Administrator passwords are stored only as salted PBKDF2-SHA256 hashes (600,000 rounds). Login tokens are signed, expire after `AUTH_TOKEN_TTL_MINUTES`, and are kept in the browser tab's `sessionStorage`, so closing the tab signs out.
- Menu addresses are checked on the server and in the form: only `/route` or `http(s)://` is accepted, and external menu links open with `rel="noopener noreferrer"`.
- `AUTH_SECRET` and the password hash live in `backend\.env` (git-ignored). If the folder is synced, treat them like any other secret; `python set_admin.py --rotate-secret` replaces the secret and signs everybody out.
