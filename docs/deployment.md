# Publish and maintain the website

The site is live at https://cvree.github.io/Voice-stat-ow/. It is served by GitHub Pages from the `cvree/Voice-stat-ow` repository.

## Publish a change

1. Run `npm run verify` in this folder.
2. Open a pull request. The workflow runs the same checks and does not deploy.
3. Merge to `main`. The workflow checks again, then deploys.
4. Open the live site on a phone and a computer. Try the home page, Fight Room and one docs page.

The workflow uploads only `dist/`. Its deploy job waits for the checks and gets only the Pages permissions it needs. All links in the site are relative, so it works under a repository path.

Never commit session data, recordings or secrets. This is a public site.

## Set it up on another repository

Push the code, then open **Settings → Pages → Build and deployment → Source** and pick **GitHub Actions**. Run the **Verify and deploy Pages** workflow on `main`. The address is shown in the finished run.

## Project links

The footer links to this repository. If you host a copy, set `repositoryUrl` in `site.config.json` and the footer uses that instead. `applicationUrl` is reserved for an actual separate application source destination; it is currently empty. Commit and push to update the website.

## Maintain and recover

- Use pull requests for review. Require the `verify` job in repository rules if you want to prevent unverified merges; this workflow alone does not configure branch protection.
- Keep Actions updated through the supplied Dependabot configuration. Major versions are pinned; organizations can additionally pin reviewed full commit SHAs.
- To roll back, revert the problematic website commit, push to `main`, and verify the new deployment. Avoid force-pushing production history.
- If the build fails, run `npm run verify` locally and fix the reported link, anchor, fixture, or renderer error.
- If deployment fails after verification, check Pages source, Actions policy, environment rules, and repository plan eligibility.
- A custom domain is optional. Configure it through Pages settings and verify its DNS/HTTPS according to GitHub’s guide before advertising it.

## Official references

- [Custom workflows with GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [Configuring the publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [GitHub Pages documentation](https://docs.github.com/en/pages)

Reviewed November 3, 2026. Provider UI, plans, and policies can change; the current GitHub documentation governs those details.
