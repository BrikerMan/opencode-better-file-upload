# Publishing to npm

OpenCode installs plugins from npm by name, so shipping a release means publishing
this package. Users then add one line to their `opencode.json`:

```json
{ "plugin": ["opencode-better-file-upload"] }
```

There are two ways to publish: **manual** (from your machine) or **automated**
(GitHub Actions on release). Set up the automated flow once and every release is a
git tag away.

---

## 0. One-time prerequisites

- An [npmjs.com](https://www.npmjs.com/) account.
- The package name is free as `opencode-better-file-upload`. If it ever gets taken,
  switch to a scoped name (see [Scoped fallback](#scoped-fallback)).
- `package.json` is already configured for publishing:
  - `"type": "module"`, `main`/`module`/`types` → `dist/…`, `exports` map
  - `"files": ["dist", "README.md", "LICENSE"]` (source, tests and `assets/` are excluded)
  - `@opencode-ai/plugin` in `peerDependencies`
  - `build` + `prepublishOnly` scripts (so `npm publish` always ships fresh `dist/`)

Verify what will be shipped at any time:

```bash
npm pack --dry-run
```

---

## 1. Manual publish

```bash
# 1. Log in (once per machine)
npm login

# 2. Bump the version (creates a commit + git tag)
npm version patch        # or: minor / major

# 3. Build is run automatically by prepublishOnly, but you can run it yourself:
npm run build

# 4. Publish
npm publish              # unscoped public package

# 5. Push the version commit + tag
git push --follow-tags
```

Then confirm:

```bash
npm view opencode-better-file-upload version
```

---

## 2. Automated publish (GitHub Actions)

A workflow at [`.github/workflows/publish.yml`](./.github/workflows/publish.yml)
publishes to npm automatically whenever you create a **GitHub Release**.

### Set it up

1. Create an **Automation** access token at
   <https://www.npmjs.com/settings/~/tokens> (type: *Automation*, so it bypasses 2FA in CI).
2. In your GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `NPM_TOKEN`
   - Value: the token from step 1.

### Cut a release

```bash
npm version minor        # bumps package.json + creates tag vX.Y.Z
git push --follow-tags
```

Then on GitHub: **Releases → Draft a new release → choose the tag → Publish release.**
The workflow builds and runs `npm publish` for you.

---

## Scoped fallback

If `opencode-better-file-upload` is unavailable, publish under your npm scope:

1. Change `name` in `package.json` to `@brikerman/opencode-better-file-upload`.
2. Publish with public access:

   ```bash
   npm publish --access public
   ```

3. Users install with the scoped name:

   ```json
   { "plugin": ["@brikerman/opencode-better-file-upload"] }
   ```

---

## After publishing

- Test it: add the plugin to a real `opencode.json` and drag a PDF into chat.
- **Get discovered:** open a PR adding the plugin to the
  [OpenCode Ecosystem](https://opencode.ai/docs/ecosystem/) list and to
  [awesome-opencode](https://github.com/sst/opencode). This is the main traffic source.
- Announce it (X/Twitter, the OpenCode Discord).
