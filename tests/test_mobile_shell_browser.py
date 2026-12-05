"""Real browser checks on isolated accounts; these are not physical iPhone tests."""
import logging
import tempfile
import threading
import unittest
from werkzeug.serving import make_server
from test_security_boundaries import isolated_application, auth_post


class MobileShellBrowserTests(unittest.TestCase):
    def test_workspace_reading_hint_preserves_default_field_focus(self):
        from playwright.sync_api import sync_playwright, expect
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            for hint in ('', ' data-workspace-autofocus="false"'):
                page.goto(self.base + '/login?table=1')
                page.set_content('<main class="campaign-tool"' + hint + '><div class="tool-heading"></div>'
                                 '<label class="campaign-select">Items<select><option value="1">One</option></select></label>'
                                 '<form><label>Entry<textarea></textarea></label></form></main>')
                page.add_script_tag(url=self.base + '/static/workspace.js')
                expect(page.locator('.workspace-content' if hint else 'textarea')).to_be_focused()
                expect(page.locator('.workspace-split')).to_have_class('workspace-split mobile-editing')
            browser.close()

    @classmethod
    def setUpClass(cls):
        logging.getLogger('werkzeug').setLevel(logging.ERROR)
        cls.directory = tempfile.TemporaryDirectory()
        _, cls.app = isolated_application(cls.directory.name)
        cls.server = make_server('127.0.0.1', 0, cls.app, threaded=True)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = 'http://127.0.0.1:' + str(cls.server.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.directory.cleanup()

    def test_phone_forms_targets_and_enlarged_text(self):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for width in (320, 390, 844):
                context = browser.new_context(viewport={'width': width, 'height': 720},
                                              is_mobile=True, has_touch=True)
                page = context.new_page()
                page.goto(self.base + '/login')
                for selector in ('input[name=username]', 'input[name=password]', 'button[type=submit]', '.remember-login'):
                    target = page.locator(selector)
                    self.assertGreaterEqual(target.bounding_box()['height'], 44)
                self.assertEqual(page.locator('input[name=username]').evaluate('el => getComputedStyle(el).fontSize'), '16px')
                page.locator('input[name=username]').focus()
                self.assertEqual(page.locator('input[name=username]').evaluate('el => getComputedStyle(el).outlineStyle'), 'solid')
                # Text enlargement should reflow rather than force horizontal scrolling.
                page.add_style_tag(content='body{font-size:28px !important}')
                self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
                self.assertNotIn('user-scalable=no', page.locator('meta[name=viewport]').get_attribute('content'))
                context.close()
            browser.close()

    def test_dialog_remains_usable_after_viewport_shrinks(self):
        from playwright.sync_api import sync_playwright, expect
        client = self.app.test_client()
        auth_post(client, '/register', {'username': 'mobile-dialog', 'password': 'test-only-password'})
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            context = browser.new_context(viewport={'width': 390, 'height': 844})
            context.add_cookies([{'name': 'dashboard_session',
                                 'value': client.get_cookie('dashboard_session').value, 'url': self.base}])
            page = context.new_page()
            page.goto(self.base + '/tools/kanban')
            page.get_by_role('button', name='+ New board', exact=True).click()
            dialog = page.locator('#new-kanban')
            expect(dialog).to_be_visible()
            expect(dialog).to_have_accessible_name('New Kanban board')
            # Exercise a small available viewport; real iOS keyboard remains a device check.
            page.set_viewport_size({'width': 390, 'height': 320})
            expect(page.locator('html')).to_have_css('--mobile-viewport-height', '320px')
            self.assertLessEqual(dialog.bounding_box()['height'], 304)
            field = dialog.locator('input[name=name]')
            field.fill('Keyboard-sized viewport')
            dialog.get_by_role('button', name='Cancel', exact=True).click()
            expect(dialog).not_to_be_visible()
            context.close()
            browser.close()

    def test_kanban_small_action_targets_and_desktop_compatibility(self):
        from playwright.sync_api import sync_playwright
        client = self.app.test_client()
        auth_post(client, '/register', {'username': 'mobile-shell', 'password': 'test-only-password'})
        created = client.post('/tools/kanban', data={'name': 'Phone board'})
        self.assertEqual(created.status_code, 302)
        board_url = created.headers['Location']
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for width in (320, 390, 1440):
                context = browser.new_context(viewport={'width': width, 'height': 900})
                context.add_cookies([{'name': 'dashboard_session',
                                     'value': client.get_cookie('dashboard_session').value, 'url': self.base}])
                page = context.new_page()
                page.goto(self.base + board_url)
                if width <= 720:
                    page.locator('.new-card-button').first.wait_for(state='visible')
                    self.assertGreater(page.locator('.new-card-button').count(), 0)
                    for value in page.locator('#phone-kanban-column option').evaluate_all('items=>items.map(item=>item.value)'):
                        page.locator('#phone-kanban-column').select_option(value)
                        button=page.locator('.new-card-button:visible')
                        box = button.bounding_box()
                        self.assertGreaterEqual(box['height'], 44)
                        self.assertGreaterEqual(box['width'], 44)
                else:
                    self.assertEqual(page.locator('.kanban-board').evaluate('el => getComputedStyle(el).display'), 'flex')
                context.close()
            browser.close()

    def test_phone_menu_keyboard_search_navigation_and_no_js_fallback(self):
        from playwright.sync_api import sync_playwright, expect
        client = self.app.test_client()
        auth_post(client, '/register', {'username': 'mobile-menu', 'password': 'test-only-password'})
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            context = browser.new_context(viewport={'width': 320, 'height': 720})
            context.add_cookies([{'name': 'dashboard_session',
                                 'value': client.get_cookie('dashboard_session').value, 'url': self.base}])
            page = context.new_page()
            page.goto(self.base + '/')
            toggle = page.get_by_role('button', name='Menu', exact=True)
            nav = page.locator('#main-navigation')
            expect(nav).not_to_be_visible()
            self.assertLessEqual(page.locator('body > header').bounding_box()['height'], 100)
            toggle.click()
            expect(nav).to_be_visible()
            page.locator('[data-utility-group=Knowledge]>summary').click()
            page.locator('[data-utility-group=Knowledge] [data-utility-menu-search]').fill('wiki')
            expect(page.locator('.utility-menu-group a:visible')).to_have_count(1)
            page.keyboard.press('Escape')
            expect(nav).to_be_visible()
            page.keyboard.press('Escape')
            expect(nav).not_to_be_visible()
            expect(toggle).to_be_focused()
            toggle.click()
            page.locator('#global-search-open').click()
            expect(page.locator('#global-search-dialog')).to_be_visible()
            page.keyboard.press('Escape')
            page.get_by_role('link', name='Settings', exact=True).click()
            expect(page).to_have_url(self.base + '/settings')
            page.set_viewport_size({'width': 1440, 'height': 900})
            expect(nav).to_be_visible()
            expect(nav).to_have_css('display', 'flex')
            expect(nav).to_have_css('flex-direction', 'row')
            expect(page.get_by_role('button', name='Menu', exact=True)).not_to_be_visible()
            context.close()
            context = browser.new_context(viewport={'width': 320, 'height': 720}, java_script_enabled=False)
            context.add_cookies([{'name': 'dashboard_session',
                                 'value': client.get_cookie('dashboard_session').value, 'url': self.base}])
            page = context.new_page()
            page.goto(self.base + '/')
            expect(page.locator('#main-navigation')).to_be_visible()
            expect(page.get_by_role('link', name='Settings', exact=True)).to_be_visible()
            context.close()
            browser.close()

    def test_ajax_column_manager_does_not_claim_a_native_form_save(self):
        from playwright.sync_api import sync_playwright,expect
        client=self.app.test_client();auth_post(client,'/register',{'username':'native-feedback','password':'fixture-only-password'})
        created=client.post('/tools/kanban',data={'name':'Feedback board'})
        self.assertEqual(created.status_code,302);board_url=created.headers['Location']
        with sync_playwright() as pw:
            browser=pw.chromium.launch();context=browser.new_context(viewport={'width':390,'height':844})
            context.add_cookies([{'name':'dashboard_session','value':client.get_cookie('dashboard_session').value,'url':self.base}])
            page=context.new_page();page.goto(self.base+board_url)
            page.locator('.kanban-column-tools summary').click();page.locator('#manage-columns').click()
            expect(page.locator('#column-manager .workspace-save-status')).to_have_count(0)
            page.locator('#column-name').fill('Review')
            page.route('**/api/tools/kanban/boards/*/columns',lambda route:route.fulfill(status=503,json={'error':'Fixture column failure'}))
            page.locator('#add-column-form button').click();expect(page.locator('#column-manager-status')).to_have_text('Fixture column failure')
            expect(page.locator('#column-manager .workspace-save-status')).to_have_count(0)
            expect(page.locator('#column-name')).to_have_value('Review')
            page.unroute('**/api/tools/kanban/boards/*/columns')
            with page.expect_navigation():page.locator('#add-column-form button').click()
            expect(page.locator('#phone-kanban-column')).to_contain_text('Review')
            browser.close()
