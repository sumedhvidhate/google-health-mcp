# Setup guide: connect Google Health to Claude

Follow this from top to bottom. It takes about 10 to 20 minutes. At the end you can ask Claude questions such as "How did I sleep last night?" using your own data.

You create your own private server. Nobody else can see your data, and the server can only read it.

## Before you start

| You need | Notes |
|---|---|
| Health data in Google Health | Open the Google Health (Fitbit) app and check that your data is there. |
| A Google account | The same one the app uses. |
| A Vercel account | The free plan is enough for personal use. |
| Node.js 20 or later | Get the LTS version from [nodejs.org](https://nodejs.org). On Windows you can run `winget install OpenJS.NodeJS.LTS`. |
| A password manager or safe place | For your access token. |
| A Claude account | With permission to add custom connectors. |

You do not need a GitHub account for this guide.

## Keep these private

Never share, post, commit or paste into a chat:

- your access token (`MCP_HTTP_TOKEN`)
- the `client_secret_….json` file from Google, or the values inside it
- `dashboard/config.json`, if you use the dashboard

## Step 1: Download

1. On the repository page, click **Code → Download ZIP**.
2. Extract the ZIP fully (Windows: right-click → **Extract All**). Do not run files from inside the ZIP.

## Step 2: Start the guided setup

- **Windows:** double-click `setup.bat`. If Windows warns about an unknown file, check you downloaded it from the repository you trust, then choose **More info → Run anyway**.
- **Mac or Linux:** open a terminal in the folder and run `node setup.mjs`.

Keep the window open until it says **Done**.

## Step 3: Vercel

1. Sign in when the browser opens.
2. When asked for a project name, press **Enter** to accept `google-health-mcp`.
3. The script shows your **access token** and copies it. **Save it now.** Vercel will not show it again.
4. Wait for the first deploy, then confirm your app's address (it ends in `.vercel.app`).

**Check:** you have the token saved and you know your app's address.

## Step 4: Google Cloud

The script opens each page. Finish it, then press **Enter** in the setup window. Google changes its page layout from time to time, so button names may differ slightly.

1. **Enable the API:** create or pick a project, then click **Enable** on the Google Health API.
2. **Set up the app:** any app name, audience **External**, your email for both contact fields. Home page: your app's address. Privacy policy: your app's address followed by `/privacy`.
3. **Publish:** on the **Audience** page, click **Publish app**. If you skip this, the sign-in expires every 7 days.
4. **Permissions:** on **Data access**, click **Add or remove scopes**. Tick the `.readonly` Google Health scopes for:
   - `activity_and_fitness`
   - `health_metrics_and_measurements`
   - `sleep`
   - `profile`
   - `settings`
   - `nutrition`

   Then click **Update** and **Save**.
5. **Create the client:** type **Web application**. Under **Authorised redirect URIs** add your app's address followed by `/oauth2callback`. Click **Create**, then **Download JSON**.

**Check:** a `client_secret_….json` file is in your Downloads folder.

## Step 5: Send the keys to Vercel

The script finds the downloaded file and asks you to confirm it. It then sends the values to your Vercel project and deploys again. You can delete the JSON file afterwards.

## Step 6: Sign in with Google

1. On the page that opens, paste your access token.
2. Click **Continue with Google** and choose the account your data is in.
3. Google shows "Google hasn't verified this app". This is your own app: click **Advanced → Go to (your app)**.
4. Allow all the permissions listed.

## Step 7: Add it to Claude

1. In Claude, go to **Settings → Connectors → Add custom connector**.
2. Paste your app's address followed by `/mcp`, then click **Connect**.
3. On the page that opens, enter your access token and click **Allow access**.

## Check that it works

Start a **new chat** and ask:

- "How did I sleep last night?"
- "What devices are paired, and when did they last sync?"
- "What did I eat yesterday?" (only if a food app syncs into Google Health)

## Optional: local dashboard

Shows the last 14 days of calories, steps, sleep and resting heart rate.

1. Open the `dashboard` folder.
2. Windows: double-click `start-dashboard.bat`. Mac or Linux: run `node dashboard.mjs`, then open <http://localhost:4321>.
3. Enter your app address and access token once.

To change them later, run `node dashboard.mjs --reset`.

## If something goes wrong

| Problem | Fix |
|---|---|
| `node` is not recognized | Install Node.js, then close the window and open it again. |
| Setup stopped part-way | Run it again. If it says the project already exists, answering **y** creates a **new token** and replaces the Google keys, so reconnect your apps afterwards. |
| `redirect_uri_mismatch` | The redirect address in Google must exactly match your app's address followed by `/oauth2callback`. |
| `Not signed in` or `Permission denied` | Open your app's address followed by `/auth` and sign in again. |
| Claude says 401 | Disconnect and reconnect the connector with the correct token. |
| Asked to sign in again every week | Click **Publish app** (step 4.3), then sign in again at `/auth`. |
| No food data | Check the Google Health app shows the food entries, and that `nutrition` was ticked in step 4.4. Then sign in again at `/auth` and start a new chat. |
| No data for today | Open the phone app so your device syncs. |

For manual setup without the script, and for other AI apps, see the [README](README.md).

## Stop or remove access

- Disconnect Google at <https://myaccount.google.com/connections>.
- Remove the connector in Claude.
- Delete the project in Vercel.
