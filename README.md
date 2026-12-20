# Effy Yue Fan portfolio

The landing page at `/` links to the full portfolio at `/portfolio/`. Each project page and its files are encrypted for publication. One unlock covers all eight projects in the same browser for up to eight hours.

## Build for GitHub Pages

Use Node.js 22 or newer. Make a staging copy of the public portfolio, starting without a `locked-projects/` directory. Run the following command from the repository root. The prompt reads the release password without echoing it, and passes it to the build script over standard input.

```sh
python3 -c 'from getpass import getpass; print(getpass("Release password: "))' |
  node _portfolio_tools/build-projects.mjs /path/to/private-projects /path/to/staging/portfolio
```

Commit the eight generated password prompt pages and the encrypted `portfolio/locked-projects/` directory from staging. Store the editable case studies and their assets outside the public repository. The project list, cover previews, and branding on the portfolio homepage are public. Use a long, unique password since visitors can download the encrypted files.

Test the staged site over localhost before pushing to the GitHub Pages branch. The deployed site requires HTTPS and a browser with service workers and Web Crypto support.

## Preview the original files locally

From the repository root, run the following commands.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r _portfolio_server/requirements.txt
.venv/bin/python _portfolio_server/serve_portfolio.py
```

Enter the portfolio password at startup, then open [the local preview](http://127.0.0.1:8750/). The server looks for a sibling `private-projects` directory. Set `PORTFOLIO_PROJECTS_DIR` to an absolute path if the files are elsewhere.
