"""Browser administrator permissions and data-preserving account management."""
import os
import tempfile
import unittest
from unittest.mock import patch
from werkzeug.security import check_password_hash
from test_security_boundaries import isolated_application, auth_post
from dashboard.database import db

class UserAdminTests(unittest.TestCase):
    def setUp(self):
        self.directory=tempfile.TemporaryDirectory();self.addCleanup(self.directory.cleanup)
        _,self.app=isolated_application(self.directory.name)
        self.admin=self.app.test_client();self.normal=self.app.test_client()
        for client,name in [(self.admin,'Admin'),(self.normal,'Member')]:
            self.assertEqual(auth_post(client,'/register',{'username':name,'password':'original-test-password'}).status_code,302)
        with self.app.app_context():
            db().execute("UPDATE dashboard_users SET is_admin=1 WHERE username='Admin'");db().commit()
            self.admin_id=db().execute("SELECT id FROM dashboard_users WHERE username='Admin'").fetchone()[0]
            self.member_id=db().execute("SELECT id FROM dashboard_users WHERE username='Member'").fetchone()[0]
        self.admin.get('/settings')
        with self.admin.session_transaction() as s:self.headers={'X-CSRF-Token':s['auth_csrf_token']}
    def create(self,**kwargs):
        return self.admin.post('/api/admin/users',json={'username':'New_user','password':'new-private-password','role':'user',**kwargs},headers=self.headers)
    def role(self,ident,role,expected='user',client=None,headers=None):
        return (client or self.admin).put(f'/api/admin/users/{ident}/role',json={'role':role,'expected_role':expected},headers=self.headers if headers is None else headers)
    def test_create_user_and_admin_with_registration_closed_keeps_actor_session(self):
        self.app.config['DASHBOARD_REGISTRATION_ENABLED']=False
        before=self.admin.get('/api/session').get_json()['user_id']
        normal=self.create();self.assertEqual(normal.status_code,201,normal.get_json());self.assertEqual(normal.get_json()['user']['role'],'user')
        admin=self.create(username='SecondAdmin',role='admin');self.assertEqual(admin.status_code,201)
        self.assertEqual(self.admin.get('/api/session').get_json()['user_id'],before)
        with self.app.app_context():
            row=db().execute("SELECT * FROM dashboard_users WHERE username='New_user'").fetchone()
            self.assertTrue(check_password_hash(row['password_hash'],'new-private-password'))
            self.assertNotEqual(row['password_hash'],'new-private-password')
        response=self.admin.get('/api/admin/users');self.assertEqual(response.status_code,200)
        self.assertNotIn('password',response.get_data(as_text=True));self.assertIn('no-store',response.headers['Cache-Control'])
        login=self.app.test_client();self.assertEqual(auth_post(login,'/login',{'username':'New_user','password':'new-private-password'}).status_code,302)
        self.assertEqual(login.get('/api/admin/users').status_code,403)
    def test_browser_admin_csrf_and_origin_are_required(self):
        anonymous=self.app.test_client()
        for client,code in [(anonymous,401),(self.normal,403)]:
            self.assertEqual(client.get('/api/admin/users').status_code,code)
            self.assertEqual(self.role(self.member_id,'admin',client=client).status_code,code)
        self.assertEqual(self.admin.post('/api/admin/users',json={'username':'NoCSRF'}).status_code,403)
        self.assertEqual(self.create_with_headers({'X-CSRF-Token':'invalid'}).status_code,403)
        self.assertEqual(self.create_with_headers({**self.headers,'Origin':'https://elsewhere.invalid'}).status_code,403)
        self.assertEqual(self.admin.get('/api/admin/users',headers={'Authorization':'Bearer invalid'}).status_code,401)
        with self.app.app_context():self.assertEqual(db().execute('SELECT COUNT(*) FROM dashboard_users').fetchone()[0],2)
    def create_with_headers(self,headers):
        return self.admin.post('/api/admin/users',json={'username':'NoAccess','password':'long-test-password','role':'admin'},headers=headers)
    def test_role_changes_take_effect_for_existing_sessions_and_preserve_data(self):
        with self.app.app_context():
            db().execute("INSERT INTO dashboard_user_settings(user_id,data,updated_at) VALUES(?,?,?)",(self.member_id,'{"preserve":"existing"}','old-date'));db().commit()
            old=dict(db().execute('SELECT * FROM dashboard_users WHERE id=?',(self.member_id,)).fetchone())
        self.assertEqual(self.role(self.member_id,'admin').status_code,200)
        self.assertEqual(self.normal.get('/api/admin/users').status_code,200)
        self.assertEqual(self.role(self.member_id,'user',expected='admin').status_code,200)
        self.assertEqual(self.normal.get('/api/admin/users').status_code,403)
        self.assertEqual(self.normal.get('/api/session').status_code,200)
        with self.app.app_context():
            new=dict(db().execute('SELECT * FROM dashboard_users WHERE id=?',(self.member_id,)).fetchone())
            self.assertEqual(new,old)
            self.assertEqual(db().execute('SELECT data FROM dashboard_user_settings WHERE user_id=?',(self.member_id,)).fetchone()[0],'{"preserve":"existing"}')
    def test_last_admin_self_demotion_and_stale_updates_are_rejected(self):
        self.assertEqual(self.role(self.admin_id,'user',expected='admin').status_code,409)
        self.assertEqual(self.role(self.member_id,'admin').status_code,200)
        self.assertEqual(self.role(self.admin_id,'user',expected='admin').status_code,409)
        self.assertEqual(self.role(self.member_id,'user',expected='user').status_code,409)
        with patch.dict(os.environ,DASHBOARD_ADMIN_USERNAME='Member'):
            self.assertEqual(self.role(self.member_id,'user',expected='admin').status_code,409)
        self.assertEqual(self.role(99999,'admin').status_code,404)
    def test_invalid_and_duplicate_submissions_do_not_overwrite_users(self):
        self.assertEqual(self.create(username='member').status_code,422)
        for data in [{'username':'x'},{'password':'short'},{'role':'superadmin'},{'role':True},{'password':'x'*1025},{'username':'<script>'}]:
            self.assertEqual(self.create(**data).status_code,400,data)
        self.assertEqual(self.admin.post('/api/admin/users',json={'username':'Injected','password':'long-test-password','is_admin':True},headers=self.headers).status_code,400)
        with patch.dict(os.environ,DASHBOARD_LEGACY_OWNER_USERNAME='OriginalOwner'):
            self.assertEqual(self.create(username='OriginalOwner').status_code,422)
        with self.app.app_context():self.assertEqual(db().execute('SELECT COUNT(*) FROM dashboard_users').fetchone()[0],2)
    def test_concurrent_cross_demotions_keep_an_administrator(self):
        from concurrent.futures import ThreadPoolExecutor
        import threading
        with self.app.app_context():db().execute('UPDATE dashboard_users SET is_admin=1');db().commit()
        barrier=threading.Barrier(2)
        def demote(actor,target):
            client=self.app.test_client()
            with client.session_transaction() as session:session.update(user_id=actor,auth_csrf_token='concurrent-csrf')
            barrier.wait(timeout=5)
            return client.put(f'/api/admin/users/{target}/role',json={'role':'user','expected_role':'admin'},headers={'X-CSRF-Token':'concurrent-csrf'}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures=[pool.submit(demote,self.admin_id,self.member_id),pool.submit(demote,self.member_id,self.admin_id)]
            codes=[future.result(timeout=10) for future in futures]
        self.assertEqual(sorted(codes),[200,403])
        with self.app.app_context():self.assertEqual(db().execute('SELECT COUNT(*) FROM dashboard_users WHERE is_admin=1').fetchone()[0],1)

    def test_settings_role_visibility_and_public_registration_remain_compatible(self):
        admin=self.admin.get('/settings').get_data(as_text=True);normal=self.normal.get('/settings').get_data(as_text=True)
        self.assertIn('data-settings-tab="users"',admin);self.assertNotIn('data-settings-tab="users"',normal)
        self.assertIn('Utility categories',normal);self.assertIn('api-key-form',normal)
        newcomer=self.app.test_client();self.assertEqual(auth_post(newcomer,'/register',{'username':'PublicUser','password':'long-test-password','role':'admin','is_admin':'1'}).status_code,302)
        self.assertEqual(newcomer.get('/api/admin/users').status_code,403)
