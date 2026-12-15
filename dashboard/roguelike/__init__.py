"""Shared controls and one previous account checkpoint per installed game."""
from dataclasses import dataclass
from pathlib import Path
import sqlite3

from flask import Blueprint, abort, current_app, jsonify, request

from dashboard.auth import current_user_id, login_required
from dashboard.auth_security import valid_csrf
from dashboard.database import db, timestamp
from dashboard.widgets.resources import mount_resources

routes = Blueprint("roguelike", __name__)


@dataclass(frozen=True)
class Slot:
    """SQL identifiers are supplied by installed widgets, never by the browser."""
    table: str
    version: str
    payload: str = "data"
    owner: str = "owner"
    keys: tuple = ()
    filename: bool = False
    updated: bool = False

    def where(self, owner):
        fields = ((self.owner, owner), *self.keys)
        return " AND ".join(f"{key}=?" for key, _ in fields), tuple(v for _, v in fields)


def mount_shell(app, slots):
    mount_resources(app, Path(__file__).parent)
    if "roguelike_slots" not in app.extensions:
        app.extensions["roguelike_slots"] = {}
        app.register_blueprint(routes)
        with sqlite3.connect(app.config["FOUR_AD_DATABASE"]) as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS roguelike_previous (
                owner INTEGER NOT NULL, game TEXT NOT NULL, version TEXT NOT NULL,
                revision INTEGER NOT NULL, captured TEXT NOT NULL, data BLOB NOT NULL,
                filename TEXT, PRIMARY KEY(owner, game))""")
    app.extensions["roguelike_slots"].update(slots)


def rotate(conn, owner, game, revision, finished=False):
    """Called inside the game's write transaction, before replacing its save."""
    from flask import has_app_context
    if not has_app_context() or "roguelike_slots" not in current_app.extensions:
        return  # standalone save-file utilities
    slot = current_app.extensions["roguelike_slots"][game]
    where, params = slot.where(owner)
    if finished:
        conn.execute(f"""DELETE FROM roguelike_previous WHERE owner=? AND game=?
            AND EXISTS (SELECT 1 FROM {slot.table} WHERE {where} AND revision=?)""",
                     (owner, game, *params, revision))
    elif revision:
        filename = "filename" if slot.filename else "NULL"
        conn.execute(f"""INSERT OR REPLACE INTO roguelike_previous
            SELECT ?,?,?,revision+1,?,{slot.payload},{filename} FROM {slot.table}
            WHERE {where} AND revision=? AND length({slot.payload})>0""",
                     (owner, game, slot.version, timestamp(), *params, revision))


@routes.route("/roguelike/checkpoint/<game>", methods=["GET", "POST"])
@login_required
def previous(game):
    slot = current_app.extensions["roguelike_slots"].get(game)
    if not slot:
        abort(404)
    owner = current_user_id()
    if request.args.get("owner") != str(owner):
        abort(403)
    conn = db()
    where, params = slot.where(owner)
    identity = (owner, game, slot.version)
    query = """FROM roguelike_previous WHERE owner=? AND game=? AND version=?"""
    if request.method == "GET":
        row = conn.execute("SELECT revision,captured " + query, identity).fetchone()
        response = jsonify(revision=row[0], captured=row[1]) if row else jsonify(revision=None)
        response.headers["Cache-Control"] = "private, no-store"
        return response
    if not valid_csrf():
        abort(403)
    revision = request.form.get("revision", type=int)
    if revision is None or not 0 < revision < 2**53:
        abort(400)
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT data,filename " + query + " AND revision=?",
                           (*identity, revision)).fetchone()
        if not row:
            abort(409)
        # Swap the checkpoints so a mistaken restore can itself be undone.
        rotate(conn, owner, game, revision)
        fields = {slot.payload: row[0]}
        if slot.filename:
            fields["filename"] = row[1]
        if slot.updated:
            fields["updated_at"] = timestamp()
        assignments = ", ".join(f"{name}=?" for name in fields)
        changed = conn.execute(f"""UPDATE {slot.table} SET revision=revision+1, {assignments}
            WHERE {where} AND revision=?""", (*fields.values(), *params, revision))
        if not changed.rowcount:
            abort(409)
    return jsonify(revision=revision + 1)
