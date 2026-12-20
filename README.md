# Effy Yue Fan portfolio

The landing page at `/` links to the full portfolio at `/portfolio/`. Project pages and the files they use go through the password prompt. One unlock covers all eight projects for the browser session.

## Preview locally

From the repository root, run the following commands.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r _portfolio_server/requirements.txt
.venv/bin/python _portfolio_server/serve_portfolio.py
```

Enter the portfolio password at startup, then open [the local preview](http://127.0.0.1:8750/). The server looks for a sibling `private-projects` directory. Set `PORTFOLIO_PROJECTS_DIR` to an absolute path if the files are elsewhere.

## Publish both pages

Deploy this repository to a host that runs Python. Upload the protected project directories to a private location on that host and set `PORTFOLIO_PROJECTS_DIR` to that path. Set `PORTFOLIO_PASSWORD` as a runtime secret. Run `python _portfolio_server/serve_portfolio.py --https` and route the HTTPS domain to the server on port 8750.

The current domain is published by GitHub Pages. Switch the domain to the Python host after testing the landing page, the portfolio button, and the password prompt on the deployment. [GitHub Pages hosting requirements](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
