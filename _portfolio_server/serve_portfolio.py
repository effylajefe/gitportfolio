"""Serve the public portfolio and the password-protected project pages."""

from argparse import ArgumentParser
from collections import defaultdict, deque
from datetime import timedelta
from getpass import getpass
from hashlib import sha256
from hmac import compare_digest
from math import ceil
import os
from pathlib import Path
from secrets import token_bytes, token_urlsafe
from threading import Lock
from time import monotonic

from flask import Flask, abort, redirect, render_template, request
from flask import send_from_directory, session, url_for
from waitress import serve
from werkzeug.middleware.dispatcher import DispatcherMiddleware


ROOT = Path(__file__).resolve().parent
SITE = ROOT.parent
PUBLIC = SITE / "portfolio"
PROJECTS = Path(os.environ.get("PORTFOLIO_PROJECTS_DIR", SITE.parent / "private-projects")).expanduser().resolve()
LANDING_ASSETS = {
    "disciplines-02-logo.png",
    "nyu-logo.png",
    "oracle-logo.png",
    "oracle-sample.png",
    "profile.png",
    "voooai-logo.png",
}
ATTEMPT_WINDOW = 300


def create_app(password, *, https=False):
    if not password:
        raise ValueError("A portfolio password is required.")

    app = Flask(__name__, static_folder=None)
    app.secret_key = token_bytes(32)
    app.config.update(
        MAX_CONTENT_LENGTH=4096,
        PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
        SESSION_COOKIE_NAME="effy_portfolio_session",
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=https,
        SESSION_REFRESH_EACH_REQUEST=False,
    )
    password_digest = sha256(password.encode()).digest()
    failures_by_client = defaultdict(deque)
    site_failures = deque()
    attempt_lock = Lock()

    def try_password(value):
        address = request.remote_addr
        with attempt_lock:
            now = monotonic()
            while site_failures and site_failures[0] <= now - ATTEMPT_WINDOW:
                site_failures.popleft()
            for client, failures in list(failures_by_client.items()):
                while failures and failures[0] <= now - ATTEMPT_WINDOW:
                    failures.popleft()
                if not failures:
                    del failures_by_client[client]

            client_failures = failures_by_client[address]
            if len(client_failures) >= 5:
                return False, ceil(client_failures[0] + ATTEMPT_WINDOW - now)
            if len(site_failures) >= 40:
                return False, ceil(site_failures[0] + ATTEMPT_WINDOW - now)
            if compare_digest(sha256(value.encode()).digest(), password_digest):
                failures_by_client.pop(address, None)
                return True, 0

            client_failures.append(now)
            site_failures.append(now)
            return False, 0

    def project_folder(slug):
        folder = PROJECTS / slug
        if not slug or slug.startswith(".") or folder.is_symlink():
            abort(404)
        if not (folder / "index.html").is_file():
            abort(404)
        return folder

    @app.after_request
    def response_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.endpoint in {"project", "unlock"}:
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["X-Robots-Tag"] = "noindex, nofollow"
        return response

    @app.get("/")
    @app.get("/index.html")
    def home():
        return send_from_directory(PUBLIC, "index.html")

    @app.get("/style.css", defaults={"filename": "style.css"})
    @app.get("/motion.js", defaults={"filename": "motion.js"})
    def home_resources(filename):
        return send_from_directory(PUBLIC, filename)

    @app.get("/assets/<path:filename>")
    def public_assets(filename):
        return send_from_directory(PUBLIC / "assets", filename)

    @app.get("/<slug>/")
    @app.get("/<slug>/<path:filename>")
    def project(slug, filename="index.html"):
        folder = project_folder(slug)
        if not session.get("project_access"):
            if filename == "index.html":
                return redirect(url_for("unlock", slug=slug))
            abort(403)
        if not (folder / filename).resolve().is_relative_to(folder):
            abort(404)
        return send_from_directory(folder, filename)

    @app.route("/_unlock/<slug>", methods=["GET", "POST"])
    def unlock(slug):
        project_folder(slug)
        destination = url_for("project", slug=slug, filename="index.html")
        if session.get("project_access"):
            return redirect(destination, code=303)

        if request.method == "GET":
            if "unlock_token" not in session:
                session["unlock_token"] = token_urlsafe(24)
            return render_template("project-access.html", slug=slug, token=session["unlock_token"])

        token = session.get("unlock_token")
        entered_token = request.form.get("token", "")
        if not token or not compare_digest(token.encode(), entered_token.encode()):
            abort(400, "Reload the password page and try again.")

        allowed, retry_after = try_password(request.form.get("password", ""))
        if allowed:
            session.clear()
            session["project_access"] = True
            return redirect(destination, code=303)

        message = "Too many attempts. Try again in a few minutes." if retry_after else "Incorrect password."
        page = render_template("project-access.html", slug=slug, token=token, message=message)
        if retry_after:
            return page, 429, {"Retry-After": str(retry_after)}
        return page, 401

    return app


def create_site(password, *, https=False):
    site = Flask(__name__, static_folder=None)

    @site.get("/")
    @site.get("/index.html")
    def landing_page():
        return send_from_directory(SITE, "index.html")

    @site.get("/<filename>")
    def landing_asset(filename):
        if filename not in LANDING_ASSETS:
            abort(404)
        return send_from_directory(SITE, filename)

    @site.get("/portfolio")
    def portfolio_redirect():
        return redirect("/portfolio/", code=308)

    portfolio = create_app(password, https=https)
    return DispatcherMiddleware(site, {"/portfolio": portfolio})


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8750)
    parser.add_argument("--https", action="store_true", help="Use secure cookies behind an HTTPS reverse proxy.")
    args = parser.parse_args()
    password = os.environ.get("PORTFOLIO_PASSWORD") or getpass("Portfolio password: ")
    if not password:
        parser.error("A portfolio password is required.")
    app = create_site(password, https=args.https)
    print(f"Portfolio server listening on http://127.0.0.1:{args.port}/", flush=True)
    serve(app, host="127.0.0.1", port=args.port, channel_timeout=60)


if __name__ == "__main__":
    main()
