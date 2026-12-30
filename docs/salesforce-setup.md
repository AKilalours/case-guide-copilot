# Setting up the Salesforce test org

About 15 minutes, free, no card. You sign in on Salesforce's own page. The app never sees your password.

1. **Create the org.** Sign up at <https://developer.salesforce.com/signup> and verify your email. Use sample data only.
2. **Create the sign-in app.** In Salesforce, open Setup, search for `External Client App Manager` and choose
   **New External Client App**. Name it `Case Guide test`, enter your email, and set Distribution State to **Local**.
3. **Turn on OAuth.** Under **API (Enable OAuth Settings)**, tick **Enable OAuth** and set:
   - Callback URL: `http://localhost:1717/callback`
   - Scopes: **Manage user data via APIs (api)** and **Perform requests at any time (refresh_token, offline_access)**
   - **Untick** Require Secret for Web Server Flow and Require Secret for Refresh Token Flow
   - **Tick** Require Proof Key for Code Exchange (PKCE)
4. **Copy the Consumer Key** from the app's Settings tab, under OAuth Settings. You do not need the Consumer Secret.
   New apps can take a few minutes to start working.
5. **Sign in, create the objects and run the suite**, in your own terminal:

```
pnpm connect salesforce:login     # asks for your org address and Consumer Key, then opens the browser
pnpm connect salesforce:setup     # creates Matter, Case Contact, Case Document and Case Note
pnpm connect faults salesforce    # writes results/connectors-salesforce.md
```

Salesforce moves these menus around, so the names may differ slightly from this list.

## Safety
- The sign-in is saved in `~/.config/case-guide-copilot/salesforce.json`, outside the repo and readable only by you.
  `pnpm connect salesforce:logout` deletes it. To cut off access fully, also revoke the app in Salesforce.
- Every command checks that the org is a Developer Edition org and stops if it is not.
- The fault suite only creates cases whose number starts with `FAULT-`, and deletes them afterwards.
