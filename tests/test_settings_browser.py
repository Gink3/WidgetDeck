"""Settings hierarchy, user management and role boundaries through the browser."""
import logging,os,secrets,tempfile,threading,unittest
from werkzeug.serving import make_server
from test_security_boundaries import isolated_application
from dashboard.database import db
from browser_auth import auth_form

class SettingsBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        logging.getLogger('werkzeug').setLevel(logging.ERROR)
        cls.directory=tempfile.TemporaryDirectory();_,cls.app=isolated_application(cls.directory.name)
        cls.server=make_server('127.0.0.1',0,cls.app,threaded=True)
        threading.Thread(target=cls.server.serve_forever,daemon=True).start();cls.base='http://127.0.0.1:'+str(cls.server.server_port)
    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown();cls.server.server_close();cls.directory.cleanup()
    def start(self,pw,admin=False):
        browser=pw.chromium.launch(executable_path=os.environ.get('SETTINGS_TEST_CHROMIUM','/usr/bin/chromium'))
        context=browser.new_context();name='settings-'+secrets.token_hex(5)
        response=context.request.post(self.base+'/register',form={**auth_form(context.request,self.base),'username':name,'password':'browser-test-passphrase'},max_redirects=0)
        self.assertEqual(response.status,302)
        if admin:
            with self.app.app_context():db().execute('UPDATE dashboard_users SET is_admin=1 WHERE username=?',(name,));db().commit()
        p=context.new_page();self.errors=[];p.on('pageerror',lambda error:self.errors.append(str(error)))
        return context,p,name
    def test_admin_creates_and_changes_roles_without_losing_settings_or_session(self):
        from playwright.sync_api import sync_playwright,expect
        with sync_playwright() as pw:
            context,p,admin=self.start(pw,admin=True);p.goto(self.base+'/settings#users')
            expect(p.get_by_role('tab',name='Users',exact=True)).to_have_attribute('aria-selected','true')
            expect(p.get_by_label('Role for '+admin,exact=True)).to_be_disabled()
            p.get_by_role('button',name='Create user',exact=True).click();dialog=p.get_by_role('dialog',name='Create user')
            name='created-'+secrets.token_hex(5);dialog.get_by_label('Username',exact=True).fill(name)
            dialog.get_by_label('Password',exact=True).fill('created-browser-passphrase')
            dialog.get_by_role('button',name='Create user',exact=True).click()
            expect(dialog).not_to_be_visible();expect(p.locator('[data-users-status]')).to_have_text('Created '+name+'.')
            role=p.get_by_label('Role for '+name,exact=True);expect(role).to_have_value('user')
            expect(p.get_by_label('Role for '+admin,exact=True)).to_be_disabled()
            row=p.locator('.settings-user-row').filter(has=p.get_by_role('heading',name=name,exact=True))
            role.select_option('admin');row.get_by_role('button',name='Save role',exact=True).click()
            expect(p.locator('[data-users-status]')).to_have_text('Role updated for '+name+'.');expect(role).to_have_value('admin')
            role.select_option('user');row.get_by_role('button',name='Save role',exact=True).click();expect(role).to_have_value('user')
            expect(row.get_by_role('button',name='Save role',exact=True)).to_be_disabled()
            p.get_by_role('button',name='Create user',exact=True).click();dialog.get_by_label('Username',exact=True).fill(name);dialog.get_by_label('Password',exact=True).fill('duplicate-passphrase')
            dialog.get_by_role('button',name='Create user',exact=True).click();expect(dialog).to_be_visible();expect(dialog.locator('[data-user-form-status]')).to_contain_text('already taken');expect(p.locator('#pwa-save-feedback')).not_to_be_visible()
            dialog.get_by_role('button',name='Cancel',exact=True).click()
            for width in (390,900,1440):
                p.set_viewport_size({'width':width,'height':900});self.assertLessEqual(p.evaluate('document.documentElement.scrollWidth'),width)
                if width==390:p.screenshot(path='/tmp/settings-mobile.png',full_page=True)
            p.screenshot(path='/tmp/settings-users-desktop.png',full_page=True)
            p.get_by_role('tab',name='Account',exact=True).click();expect(p.get_by_role('heading',name='Your account')).to_be_visible()
            self.assertIn(admin,p.locator('.settings-account-details').inner_text());self.assertEqual(self.errors,[]);context.browser.close()
    def test_normal_user_tabs_keyboard_and_existing_controls(self):
        from playwright.sync_api import sync_playwright,expect
        with sync_playwright() as pw:
            context,p,name=self.start(pw);p.goto(self.base+'/settings#users')
            expect(p.get_by_role('tab',name='Users',exact=True)).to_have_count(0);expect(p.get_by_role('tab',name='Account',exact=True)).to_have_attribute('aria-selected','true')
            p.goto(self.base+'/settings#utility-categories-panel');expect(p.get_by_role('tab',name='Utilities',exact=True)).to_have_attribute('aria-selected','true')
            p.get_by_role('tab',name='Account',exact=True).click();p.get_by_role('tab',name='Account',exact=True).focus();p.keyboard.press('ArrowRight')
            expect(p.get_by_role('heading',name='Utility categories',exact=True)).to_be_visible()
            p.locator('#utility-category-name').fill('Browser Settings');p.locator('#utility-category-create').get_by_role('button',name='Add category').click()
            expect(p.locator('#utility-category-list')).to_contain_text('Browser Settings')
            p.get_by_role('tab',name='API keys',exact=True).click();expect(p.locator('#api-key-form')).to_be_visible()
            p.reload();expect(p.get_by_role('tab',name='API keys',exact=True)).to_have_attribute('aria-selected','true')
            expect(p.locator('#api-key-services select').first).to_be_visible()
            p.locator('#api-key-form').get_by_label('Key name',exact=True).fill('Settings browser key')
            p.locator('#api-key-services select').first.select_option('read');p.get_by_role('button',name='Create API key',exact=True).click()
            expect(p.locator('#api-key-secret')).to_be_visible();p.get_by_role('button',name='I have saved the key',exact=True).click();expect(p.locator('#api-key-secret')).not_to_be_visible()
            self.assertEqual(context.request.get(self.base+'/api/admin/users').status,403)
            for width in (390,1440):
                p.set_viewport_size({'width':width,'height':900});self.assertLessEqual(p.evaluate('document.documentElement.scrollWidth'),width)
                if width==390:p.screenshot(path='/tmp/settings-mobile.png',full_page=True)
            p.screenshot(path='/tmp/settings-account-mobile.png',full_page=True)
            self.assertEqual(self.errors,[]);context.browser.close()
