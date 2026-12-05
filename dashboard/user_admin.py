"""Browser-only account administration; roles never grant access to users' data."""
from functools import wraps
import os
import sqlite3

from flask import Blueprint, current_app, jsonify, make_response, request, session
from werkzeug.security import generate_password_hash

from dashboard.auth import current_user
from dashboard.auth_security import valid_csrf
from dashboard.database import db, timestamp

routes = Blueprint('user_admin', __name__, url_prefix='/api/admin/users')


def administrator(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if request.headers.get('Authorization') or not session.get('user_id'):
            return jsonify(error='Sign in as an administrator.'), 401
        user = current_user()
        if not user or not user['is_admin']:
            return jsonify(error='Administrator access required.'), 403
        if request.content_length and request.content_length > 16 * 1024:
            return jsonify(error='Submission is too large.'), 413
        if request.method != 'GET' and not valid_csrf():
            return jsonify(error='Reload settings and try again.'), 403
        response = make_response(view(*args, **kwargs))
        response.headers['Cache-Control'] = 'private, no-store'
        if response.status_code in (400, 422):
            response.headers['X-WidgetDeck-Outcome'] = 'validation'
        return response
    return wrapped


def summary(row):
    return {'id': row['id'], 'username': row['username'],
            'role': 'admin' if row['is_admin'] else 'user', 'created_at': row['created_at'],
            'role_managed': deployment_administrator(row)}


def deployment_administrator(row):
    username = os.environ.get('DASHBOARD_ADMIN_USERNAME') or ''
    return bool(row['is_admin'] and username and row['username'].casefold() == username.casefold())


def active_administrator(connection):
    # Recheck within the write transaction: another administrator may have
    # changed the caller's role since this request was authenticated.
    row = connection.execute('SELECT is_admin FROM dashboard_users WHERE id=?',
                             (session['user_id'],)).fetchone()
    return bool(row and row['is_admin'])


@routes.get('')
@administrator
def list_users():
    rows = db().execute('SELECT id,username,is_admin,created_at FROM dashboard_users ORDER BY username COLLATE NOCASE,id')
    return jsonify(users=[summary(row) for row in rows], current_user_id=session['user_id'])


@routes.post('')
@administrator
def create_user():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'username', 'password', 'role'}:
        return jsonify(error='Supply a username, password and role.'), 400
    username, password, role = data.get('username'), data.get('password'), data.get('role', 'user')
    if not isinstance(username, str):
        return jsonify(error='Supply a username.'), 400
    username = username.strip()
    if not 3 <= len(username) <= 40 or not username.replace('_', '').replace('-', '').isalnum():
        return jsonify(error='Use 3–40 letters, numbers, hyphens, or underscores.'), 400
    if not isinstance(password, str) or not 10 <= len(password) <= 1024:
        return jsonify(error='Use a password of 10–1024 characters.'), 400
    if role not in ('admin', 'user'):
        return jsonify(error='Choose Admin or Normal user.'), 400
    reserved = (current_app.config.get('DASHBOARD_LEGACY_OWNER_USERNAME'),
                os.environ.get('DASHBOARD_LEGACY_OWNER_USERNAME'), os.environ.get('DASHBOARD_ADMIN_USERNAME'))
    if any(name and username.casefold() == str(name).casefold() for name in reserved):
        return jsonify(error='That username is reserved by this deployment.'), 422
    password_hash = generate_password_hash(password)
    connection = db()
    connection.execute('BEGIN IMMEDIATE')
    try:
        if not active_administrator(connection):
            connection.rollback()
            return jsonify(error='Administrator access changed. Reload settings.'), 403
        cursor = connection.execute('INSERT INTO dashboard_users(username,password_hash,is_admin,created_at) VALUES(?,?,?,?)',
                                    (username, password_hash, int(role == 'admin'), timestamp()))
        row = connection.execute('SELECT id,username,is_admin,created_at FROM dashboard_users WHERE id=?', (cursor.lastrowid,)).fetchone()
        connection.commit()
    except sqlite3.IntegrityError:
        connection.rollback()
        return jsonify(error='That username is already taken.'), 422
    except Exception:
        connection.rollback()
        raise
    return jsonify(user=summary(row)), 201


@routes.put('/<int:user_id>/role')
@administrator
def change_role(user_id):
    data = request.get_json(silent=True)
    if (not isinstance(data, dict) or set(data) != {'role', 'expected_role'}
            or data['role'] not in ('admin', 'user') or data['expected_role'] not in ('admin', 'user')):
        return jsonify(error='Supply the current and new role.'), 400
    connection = db()
    connection.execute('BEGIN IMMEDIATE')
    try:
        if not active_administrator(connection):
            connection.rollback()
            return jsonify(error='Administrator access changed. Reload settings.'), 403
        row = connection.execute('SELECT id,username,is_admin,created_at FROM dashboard_users WHERE id=?', (user_id,)).fetchone()
        if row is None:
            connection.rollback()
            return jsonify(error='User not found.'), 404
        if summary(row)['role'] != data['expected_role']:
            connection.rollback()
            return jsonify(error='This role changed elsewhere. Reload the user list.'), 409
        if row['is_admin'] and data['role'] == 'user':
            if deployment_administrator(row):
                connection.rollback()
                return jsonify(error='This administrator is managed by deployment configuration.'), 409
            if connection.execute('SELECT COUNT(*) FROM dashboard_users WHERE is_admin=1').fetchone()[0] <= 1:
                connection.rollback()
                return jsonify(error='Keep at least one administrator.'), 409
            if user_id == session['user_id']:
                connection.rollback()
                return jsonify(error='Another administrator must change your role.'), 409
        connection.execute('UPDATE dashboard_users SET is_admin=? WHERE id=?', (int(data['role'] == 'admin'), user_id))
        result = {**summary(row), 'role': data['role']}
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    return jsonify(user=result)
