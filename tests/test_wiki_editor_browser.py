from browser_auth import auth_form
"""Run with WIKI_FRONTEND_BUILD pointing to a built static/mindmaps directory."""
import os
import tempfile
import threading
import unittest
from io import BytesIO
from pathlib import Path

from flask import request, send_from_directory
from PIL import Image
from werkzeug.serving import make_server
from test_dashboard_tools import test_app


@unittest.skipUnless(os.environ.get('WIKI_FRONTEND_BUILD') or os.environ.get('WIKI_TEST_BASE_URL'), 'Requires built frontend and Playwright Chromium')
class WikiEditorBrowserTests(unittest.TestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        self.content = '\n'.join(f'Line {i}: article content' for i in range(250))
        self.base = os.environ.get('WIKI_TEST_BASE_URL')
        if self.base:
            assert self.base == 'http://127.0.0.1:8020', 'Live tests are development-only'
        else:
            self.directory = tempfile.TemporaryDirectory()
            self.addCleanup(self.directory.cleanup)
            app = test_app(self.directory.name)

            @app.before_request
            def built_assets():
                if request.path.startswith('/static/mindmaps/'):
                    return send_from_directory(os.environ['WIKI_FRONTEND_BUILD'], request.path[len('/static/mindmaps/'):])

            self.client = app.test_client()
            self.client.post('/tools/wiki/api/pages', json={'title': 'Scroll test', 'content': self.content})
            self.server = make_server('127.0.0.1', 0, app, threaded=True)
            threading.Thread(target=self.server.serve_forever, daemon=True).start()
            self.addCleanup(self.server.shutdown)
            self.base = f'http://127.0.0.1:{self.server.server_port}'
        self.playwright = sync_playwright().start()
        self.addCleanup(self.playwright.stop)
        executable = os.environ.get("WIKI_TEST_CHROMIUM")
        self.browser = self.playwright.chromium.launch(**({"executable_path": executable} if executable else {}))
        self.addCleanup(self.browser.close)
        self.page = self.browser.new_page(viewport={'width': 1440, 'height': 1000})
        self.page.set_default_timeout(10000)
        if os.environ.get('WIKI_TEST_BASE_URL'):
            import secrets
            from types import SimpleNamespace
            result = self.page.request.post(self.base+'/register', form={**auth_form(self.page.request,self.base),
                'username': 'wiki-test-'+secrets.token_hex(5), 'password': secrets.token_urlsafe(30)}, max_redirects=0)
            self.assertEqual(result.status, 302)
            self.client = SimpleNamespace(post=lambda path, json: SimpleNamespace(
                json=self.page.request.post(self.base+path, data=json).json()))
            self.client.post('/tools/wiki/api/pages', json={'title': 'Scroll test', 'content': self.content})
        self.page.goto(self.base + '/tools/wiki/scroll-test?edit=1')
        self.editor = self.page.get_by_role('textbox', name='Article Markdown')
        self.editor.wait_for()

    def test_widgets_share_a_continuous_viewport_gradient(self):
        for route in ('/tools/wiki/','/tools/wiki/scroll-test','/tools/kanban'):
            response=self.page.goto(self.base+route)
            self.assertEqual(response.status,200)
            # Widget styles load before the shared workspace stylesheet and may
            # target body:has(.widget-shell), as the character creator does.
            self.page.evaluate("""()=>{const style=document.createElement('style');style.textContent='body:has(main){background:var(--paper)}';document.head.prepend(style)}""")
            for width in (390,1440):
                self.page.set_viewport_size({'width':width,'height':1000})
                self.page.evaluate('window.scrollTo(0,document.body.scrollHeight)')
                styles=self.page.evaluate("""()=>({background:getComputedStyle(document.body).backgroundImage,
                    attachment:getComputedStyle(document.body).backgroundAttachment,
                    height:document.body.getBoundingClientRect().height,
                    dashboard:[...document.querySelectorAll('.dashboard')].map(e=>getComputedStyle(e).backgroundColor)})""")
                self.assertIn('linear-gradient',styles['background'])
                self.assertEqual(styles['attachment'],'fixed')
                self.assertGreaterEqual(styles['height'],1000)
                self.assertTrue(all(color=='rgba(0, 0, 0, 0)' for color in styles['dashboard']))

    def upload(self, captioned=False):
        data = BytesIO()
        Image.new('RGB', (4, 4)).save(data, format='PNG')
        self.page.get_by_role('button', name='Insert', exact=True).click()
        with self.page.expect_file_chooser() as chooser:
            self.page.get_by_role('button', name='Captioned image' if captioned else 'Insert image', exact=not captioned).click()
        chooser.value.set_files({'name': 'sample.png', 'mimeType': 'image/png', 'buffer': data.getvalue()})

    def test_save_returns_to_rendered_article_in_edit_and_split_modes(self):
        from playwright.sync_api import expect
        for mode in ('Edit', 'Preview'):
            with self.subTest(mode=mode):
                self.page.goto(self.base + '/tools/wiki/scroll-test?edit=1')
                editor = self.page.get_by_role('textbox', name='Article Markdown')
                content = 'Saved from ' + mode
                editor.fill(content)
                self.page.get_by_role('button', name=mode, exact=True).click()
                toolbar = self.page.locator('.wiki-toolbar')
                toolbar.get_by_role('button', name='Save', exact=True).click()
                expect(self.page.locator('#article-top')).to_contain_text(content)
                expect(toolbar.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
                expect(toolbar.get_by_role('button', name='Save', exact=True)).to_have_count(0)
                stored = self.page.request.get(self.base + '/tools/wiki/api/pages/scroll-test').json()['page']
                self.assertEqual(stored['content'], content)
                toolbar.get_by_role('button', name='Wiki library', exact=True).click()
                expect(self.page).to_have_url(self.base + '/tools/wiki?library=1')

    def test_save_without_changes_keeps_page_workspace_and_reloads_as_rendered(self):
        from playwright.sync_api import expect
        toolbar = self.page.locator('.wiki-toolbar')
        toolbar.get_by_role('button', name='Save', exact=True).click()
        expect(toolbar.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(self.page).to_have_url(self.base + '/tools/wiki/scroll-test')
        expect(self.page.locator('#article-top')).to_be_focused()
        expect(toolbar.get_by_role('button', name='Wiki library', exact=True)).to_be_visible()
        toolbar.get_by_role('button', name='Edit', exact=True).click()
        expect(self.editor).to_have_value(self.content)
        toolbar.get_by_role('button', name='Save', exact=True).click()
        self.page.reload()
        expect(toolbar.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(self.page.locator('#article-top')).to_contain_text('Line 0: article content')

    def test_library_and_editor_render_without_secure_context_uuid(self):
        from playwright.sync_api import expect
        errors=[];self.page.on('pageerror',lambda error:errors.append(str(error)))
        self.page.add_init_script("Object.defineProperty(Crypto.prototype,'randomUUID',{value:undefined,configurable:true})")
        self.page.goto(self.base+'/tools/wiki')
        expect(self.page.get_by_role('button',name='New page',exact=True)).to_be_visible()
        expect(self.page.locator('.wiki-page-card').get_by_role('heading',name='Scroll test',exact=True)).to_be_visible()
        self.page.goto(self.base+'/tools/wiki/scroll-test?edit=1')
        expect(self.editor).to_be_visible();self.editor.fill('HTTP LAN draft remains editable.')
        self.page.get_by_role('button',name='Save',exact=True).click()
        expect(self.page.locator('#article-top')).to_contain_text('HTTP LAN draft remains editable.')
        self.assertEqual(errors,[])

    def test_library_entry_and_local_draft_return(self):
        from playwright.sync_api import expect
        self.page.route('**/api/pages/scroll-test', lambda route: route.fulfill(
            status=503, content_type='application/json', body='{"error":"Server unavailable"}')
            if route.request.method == 'PUT' else route.continue_())
        self.editor.fill('Draft preserved when returning to library')
        self.page.get_by_role('button', name='Wiki library', exact=True).click()
        expect(self.page).to_have_url(self.base + '/tools/wiki?library=1')
        self.page.goto(self.base + '/tools/wiki')
        expect(self.page.locator('#wiki-root')).to_have_attribute('data-page', 'library')
        self.page.goto(self.base + '/tools/wiki/scroll-test')
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_class('selected')
        self.assertTrue(self.page.evaluate("Object.values(localStorage).some(value => value.includes('Draft preserved when returning to library'))"))

    def test_library_cards_and_shortcuts_open_reading_mode(self):
        from playwright.sync_api import expect
        self.page.goto(self.base + '/tools/wiki')
        card = self.page.locator('.wiki-page-card').filter(has=self.page.get_by_role('heading', name='Scroll test', exact=True))
        card.get_by_role('button', name='Pin Scroll test', exact=True).click()
        card.get_by_role('link', name='Scroll test', exact=True).click()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_class('selected')
        expect(self.page.get_by_role('textbox', name='Article Markdown')).to_have_count(0)
        self.page.get_by_role('button', name='Wiki library', exact=True).click()
        shortcuts = self.page.locator('.wiki-shortcut-pages')
        links = shortcuts.get_by_role('link', name='Scroll test', exact=True)
        expect(links).to_have_count(2)
        for href in links.evaluate_all('(links) => links.map(link => link.getAttribute("href"))'):
            self.assertNotIn('edit=1', href)
        links.first.click()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_class('selected')
        self.page.get_by_role('button', name='Edit', exact=True).click()
        expect(self.page.get_by_role('textbox', name='Article Markdown')).to_be_visible()

    def test_failed_save_keeps_editor_and_draft(self):
        from playwright.sync_api import expect
        self.page.route('**/api/pages/scroll-test', lambda route: route.fulfill(
            status=503, content_type='application/json', body='{"error":"Server unavailable"}')
            if route.request.method == 'PUT' else route.continue_())
        self.editor.fill('Keep this unsaved draft')
        self.page.locator('.wiki-toolbar').get_by_role('button', name='Save', exact=True).click()
        expect(self.page.get_by_role('alert')).to_contain_text('Server unavailable')
        expect(self.editor).to_have_value('Keep this unsaved draft')
        expect(self.page.locator('.wiki-toolbar').get_by_role('button', name='Save', exact=True)).to_be_enabled()
        self.assertIn('/tools/wiki/scroll-test', self.page.url)

    def test_infobox_rows_survive_pending_and_repeated_autosaves(self):
        content = ':::infobox\n| Field | Value |\n| --- | --- |\n| Author | First |\n:::\nAfter'
        pending = []
        self.page.route('**/api/pages/scroll-test', lambda route: pending.append(route)
                        if route.request.method == 'PUT' else route.continue_())
        self.editor.fill(content)
        self.page.wait_for_timeout(800)
        self.assertEqual(len(pending), 1)
        content = content.replace('\n:::', '\n|  |  |\n| Partial |\n:::')
        self.editor.fill(content)
        pending[0].continue_()
        self.page.unroute('**/api/pages/scroll-test')
        self.page.wait_for_function("""async (content) => {
          const response = await fetch('/tools/wiki/api/pages/scroll-test');
          return (await response.json()).page.content === content;
        }""", arg=content)
        self.assertEqual(self.editor.input_value(), content)
        self.page.goto(self.base+'/tools/wiki/scroll-test?edit=1')
        self.editor.wait_for()
        self.assertEqual(self.editor.input_value(), content)

    def test_table_format_and_autosave_preserve_caret_selection_and_viewport(self):
        content = self.content[:self.content.index('Line 25')] + '| A | B |\n| --- | --- |\n| Longer cell | xyz |\n' + self.content
        self.editor.fill(content)
        at = content.index('xyz') + 2
        self.editor.evaluate('(el, at) => { el.focus(); el.setSelectionRange(at, at); el.scrollTop = 350; }', at)
        top = self.editor.evaluate('el => el.scrollTop')
        self.page.get_by_role('button', name='Format table', exact=True).click()
        self.page.wait_for_timeout(100)
        state = self.editor.evaluate('el => ({value: el.value, at: el.selectionStart, end: el.selectionEnd, top: el.scrollTop})')
        self.assertEqual(state['at'], state['value'].index('xyz')+2)
        self.assertEqual(state['end'], state['at'])
        self.assertEqual(state['top'], top)
        self.editor.evaluate('el => { el.setSelectionRange(10, 25, "backward"); el.scrollTop = 350; }')
        self.page.wait_for_timeout(1000)
        state = self.editor.evaluate('el => ({at: el.selectionStart, end: el.selectionEnd, direction: el.selectionDirection, top: el.scrollTop})')
        self.assertEqual(state, {'at': 10, 'end': 25, 'direction': 'backward', 'top': 350})

    def test_saved_html_import_with_companion_folder_through_library(self):
        with tempfile.TemporaryDirectory() as folder:
            assets = Path(folder)/'story_files'
            assets.mkdir()
            Image.new('RGB', (4, 4), 'blue').save(assets/'photo.png')
            html = Path(folder)/'story.html'
            html.write_text('<html><title>Saved browser article</title><body><nav>Junk navigation</nav><article>'
                            '<h1>Saved browser article</h1><p>Readable article content kept completely offline.</p>'
                            '<img src="story_files/photo.png" alt="Offline photo"><script>alert(1)</script>'
                            '</article></body></html>')
            self.page.goto(self.base+'/tools/wiki?library=1')
            self.page.locator('.wiki-heading-actions .workspace-more summary').click()
            self.page.get_by_role('button', name='Import HTML', exact=True).click()
            self.page.get_by_label('Saved HTML file', exact=True).set_input_files(str(html))
            self.page.get_by_label('Companion images folder (optional)', exact=True).set_input_files(str(assets))
            self.page.get_by_role('button', name='Import saved page', exact=True).click()
            self.page.get_by_role('dialog', name='Import saved HTML').get_by_role('link', name='Saved browser article', exact=True).click()
            self.editor.wait_for()
            content = self.editor.input_value()
            self.assertIn('Readable article content', content)
            self.assertNotIn('Junk navigation', content)
            self.assertNotIn('alert(1)', content)
            url = content.split('![Offline photo](')[1].split(')')[0]
            self.assertEqual(self.page.request.get(self.base+url).status, 200)

    @unittest.skipUnless(os.environ.get('WIKI_TEST_BASE_URL'), 'Public URL check runs only against development')
    def test_public_url_import_through_library(self):
        self.page.goto(self.base+'/tools/wiki?library=1')
        self.page.locator('.wiki-heading-actions .workspace-more summary').click()
        self.page.get_by_role('button', name='Import URL', exact=True).click()
        self.page.get_by_label('Web page URL', exact=True).fill('https://example.com/')
        self.page.get_by_role('button', name='Import page', exact=True).click()
        self.page.get_by_role('dialog', name='Import web page').get_by_role('link', name='Example Domain', exact=True).wait_for(timeout=50000)
        self.page.get_by_role('dialog', name='Import web page').get_by_role('link', name='Example Domain', exact=True).click()
        self.page.get_by_role('button', name='Edit', exact=True).click()
        self.editor.wait_for()
        self.assertIn('Source: <https://example.com/>', self.editor.input_value())

    def test_image_library_tags_search_and_page_references_persist(self):
        output = BytesIO()
        Image.new('RGB', (4, 4), 'blue').save(output, format='PNG')
        response = self.page.request.post(self.base+'/tools/wiki/api/images', multipart={
            'image': {'name': 'catalog.png', 'mimeType': 'image/png', 'buffer': output.getvalue()}})
        self.assertEqual(response.status, 201)
        image = response.json()['image']
        self.client.post('/tools/wiki/api/pages', json={'title': 'Catalog reference', 'content': f"![photo]({image['url']})"})
        self.page.goto(self.base+'/tools/wiki?library=1')
        self.page.locator('.wiki-heading-actions .workspace-more summary').click()
        self.page.get_by_role('button', name='Image library', exact=True).click()
        dialog = self.page.get_by_role('dialog', name='Image library', exact=True)
        dialog.get_by_role('heading', name='catalog.png', exact=True).wait_for()
        self.assertEqual(dialog.get_by_role('link', name='Catalog reference', exact=True).count(), 1)
        dialog.get_by_label('Tags for catalog.png', exact=True).fill('reference, science')
        dialog.get_by_role('button', name='Save tags', exact=True).click()
        self.page.wait_for_function("""async () => {
          const r = await fetch('/tools/wiki/api/images?q=science');
          return (await r.json()).images.length === 1;
        }""")
        dialog.get_by_label('Search images', exact=True).fill('science')
        dialog.get_by_role('heading', name='catalog.png', exact=True).wait_for()
        dialog.get_by_role('button', name='Close image library', exact=True).click()
        self.page.reload()
        self.page.locator('.wiki-heading-actions .workspace-more summary').click()
        self.page.get_by_role('button', name='Image library', exact=True).click()
        self.assertEqual(dialog.get_by_label('Tags for catalog.png', exact=True).input_value(), 'reference, science')

    def test_image_insertion_preserves_scroll_and_caret(self):
        at = self.content.index('Line 20')
        self.editor.evaluate('(el, at) => { el.focus(); el.setSelectionRange(at, at); el.scrollTop = 300; }', at)
        before = self.editor.evaluate('el => el.scrollTop')
        self.upload()
        self.page.wait_for_function("""() => document.querySelector('textarea[aria-label="Article Markdown"]').value.includes('![sample.png]')""")
        self.page.wait_for_timeout(100)
        state = self.editor.evaluate('el => ({value: el.value, top: el.scrollTop, caret: el.selectionStart})')
        self.assertEqual(state['top'], before)
        self.assertTrue(state['value'].startswith(self.content[:at] + '![sample.png]('))
        self.assertEqual(state['caret'], state['value'].index(')', at) + 1)

    def test_upload_does_not_discard_edits_made_while_pending(self):
        pending = []
        self.page.route('**/api/images', lambda route: pending.append(route))
        self.editor.evaluate('el => { el.focus(); el.setSelectionRange(0, 0); }')
        self.upload()
        self.page.wait_for_timeout(100)
        self.assertEqual(len(pending), 1)
        self.editor.fill(self.content + '\nNew text during upload')
        pending[0].continue_()
        self.page.wait_for_function("""() => document.querySelector('textarea[aria-label="Article Markdown"]').value.includes('![sample.png]')""")
        self.assertIn('New text during upload', self.editor.input_value())
        self.assertIn('Line 249', self.editor.input_value())

    def test_captioned_image_picker_uploads_and_inserts_a_rendered_figure(self):
        at = self.content.index('Line 20')
        self.editor.evaluate('(el, at) => { el.focus(); el.setSelectionRange(at, at); el.scrollTop = 300; }', at)
        before = self.editor.evaluate('el => el.scrollTop')
        self.upload(captioned=True)
        self.page.wait_for_function("""() => document.querySelector('textarea[aria-label="Article Markdown"]').value.includes(':::figure right')""")
        value = self.editor.input_value()
        self.assertTrue(value.startswith(self.content[:at] + '\n\n:::figure right\n![sample.png](/tools/wiki/api/images/'))
        self.assertIn('\n\nCaption for this image.\n:::\n', value)
        self.assertNotIn('/path/to/image.jpg', value)
        self.assertEqual(self.editor.evaluate('el => el.scrollTop'), before)
        # Preview mode renders the existing right-aligned figure component.
        self.page.get_by_role('button', name='Read', exact=True).click()
        figure = self.page.locator('figure.wiki-figure')
        figure.wait_for(state='visible')
        self.assertEqual(figure.locator('figcaption').inner_text(), 'Caption for this image.')
        self.assertTrue(figure.locator('img').get_attribute('src').startswith('/tools/wiki/api/images/'))

    def test_cancel_captioned_picker_does_not_insert_a_placeholder(self):
        self.page.get_by_role('button', name='Insert', exact=True).click()
        with self.page.expect_file_chooser() as chooser:
            self.page.get_by_role('button', name='Captioned image').click()
        chooser.value.set_files([])
        self.assertEqual(self.editor.input_value(), self.content)
        # A subsequent normal image upload must still insert ordinary Markdown.
        self.upload()
        self.page.wait_for_function("""() => document.querySelector('textarea[aria-label="Article Markdown"]').value.includes('![sample.png]')""")
        self.assertNotIn(':::figure right', self.editor.input_value())

    def test_word_wrap_persists_across_pages_and_reload_without_changing_text(self):
        self.page.get_by_role('button', name='More formatting', exact=True).click()
        toggle = self.page.get_by_role('button', name='Word wrap', exact=True)
        self.assertEqual(toggle.get_attribute('aria-pressed'), 'true')
        self.assertEqual(self.editor.get_attribute('wrap'), 'soft')
        toggle.click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'off')
        self.assertEqual(self.editor.input_value(), self.content)
        long_content = 'Long line ' + 'word ' * 300
        self.client.post('/tools/wiki/api/pages', json={'title': 'Second page', 'content': long_content})
        self.page.goto(self.base + '/tools/wiki/second-page?edit=1')
        self.editor.wait_for()
        self.page.get_by_role('button', name='More formatting', exact=True).click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'off')
        self.assertTrue(self.editor.evaluate('el => el.scrollWidth > el.clientWidth'))
        self.page.reload()
        self.editor.wait_for()
        self.page.get_by_role('button', name='More formatting', exact=True).click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'off')
        toggle.click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'soft')
        self.assertTrue(self.editor.evaluate('el => el.scrollWidth <= el.clientWidth + 1'))
        self.assertEqual(self.editor.input_value(), long_content)
        self.page.reload()
        self.editor.wait_for()
        self.page.get_by_role('button', name='More formatting', exact=True).click()
        self.assertEqual(toggle.get_attribute('aria-pressed'), 'true')

    def test_word_wrap_still_toggles_when_storage_is_blocked(self):
        self.page.evaluate('() => { Storage.prototype.setItem = () => { throw new Error("Storage blocked"); }; }')
        self.page.get_by_role('button', name='More formatting', exact=True).click()
        toggle = self.page.get_by_role('button', name='Word wrap', exact=True)
        toggle.click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'off')
        toggle.click()
        self.assertEqual(self.editor.get_attribute('wrap'), 'soft')
        self.assertEqual(self.editor.input_value(), self.content)

    def test_math_symbol_suggestions_accept_enter_and_escape(self):
        self.editor.fill('$')
        self.editor.press_sequentially('\\alp')
        suggestions = self.page.get_by_role('listbox', name='math suggestions')
        suggestions.wait_for(state='visible')
        self.assertIn('α', suggestions.inner_text())
        self.editor.press('Enter')
        self.assertEqual(self.editor.input_value(), '$\\alpha ')
        self.editor.press_sequentially('\\bet')
        suggestions.wait_for(state='visible')
        self.editor.press('Escape')
        suggestions.wait_for(state='hidden')
        self.assertEqual(self.editor.input_value(), '$\\alpha \\bet')

    def test_math_template_suggestions_accept_click_and_position_caret(self):
        self.editor.fill('$$\n')
        self.editor.press_sequentially('\\fr')
        self.page.get_by_role('option', name='\\frac — fraction', exact=True).click()
        self.assertEqual(self.editor.input_value(), '$$\n\\frac{}{}')
        self.assertEqual(self.editor.evaluate('el => el.selectionStart'), 9)
        self.editor.press_sequentially('1')
        self.assertEqual(self.editor.input_value(), '$$\n\\frac{1}{}')

    def test_table_tools_add_remove_and_undo_with_persisted_content(self):
        content='Before\n\n| Name | Value |\n| --- | --- |\n| Alpha | one |\n| Beta | two |\n\nAfter'
        self.editor.fill(content)
        def command(label,needle):
            self.editor.evaluate('(el,needle)=>{el.focus();const at=el.value.indexOf(needle);el.setSelectionRange(at,at)}',needle)
            self.page.get_by_role('button',name=label,exact=True).click()
        command('Insert row below','Alpha')
        self.assertEqual(len([line for line in self.editor.input_value().splitlines() if line.startswith('|')]),5)
        command('Insert column right','Alpha')
        self.assertIn('New column',self.editor.input_value())
        command('Delete column','New column')
        self.assertNotIn('New column',self.editor.input_value())
        command('Delete row','Beta')
        self.assertNotIn('Beta',self.editor.input_value())
        self.page.get_by_role('button',name='Undo',exact=True).click()
        self.assertIn('Beta',self.editor.input_value())
        expected=self.editor.input_value()
        self.assertTrue(expected.startswith('Before\n\n'));self.assertTrue(expected.endswith('\n\nAfter'))
        with self.page.expect_response(lambda r: r.request.method == 'PUT' and r.url.endswith('/api/pages/scroll-test')) as saved:
            self.editor.press('Control+s')
        self.assertEqual(saved.value.json()['page']['content'],expected)
        self.page.get_by_text('Saved',exact=True).first.wait_for()
        self.page.goto(self.base+'/tools/wiki/scroll-test?edit=1');self.editor.wait_for()
        self.assertEqual(self.editor.input_value(),expected)

    def test_mobile_suggestions_do_not_move_editor_top(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.page.wait_for_selector('.wiki-editor.wiki-phone')
        self.editor.fill('$')
        before = self.editor.bounding_box()
        self.editor.press_sequentially('\\alp')
        self.page.get_by_role('listbox', name='math suggestions').wait_for(state='visible')
        after = self.editor.bounding_box()
        self.assertAlmostEqual(before['y'], after['y'], delta=1)
        self.assertGreater(after['height'], 80)
        self.editor.press('Escape')
        self.assertAlmostEqual(before['y'], self.editor.bounding_box()['y'], delta=1)
        self.assertEqual(self.editor.input_value(), '$\\alp')

    def test_save_status_combines_device_and_server_messages(self):
        pending = []
        self.page.route('**/api/pages/scroll-test', lambda route: pending.append(route) if route.request.method == 'PUT' else route.continue_())
        self.editor.fill('Draft awaiting server')
        status = self.page.locator('.wiki-save-status')
        self.page.wait_for_function("() => document.querySelector('.wiki-save-status').getAttribute('aria-label').includes('Draft saved on this device.')")
        self.assertEqual(self.page.locator('.wiki-local-status').count(), 0)
        self.page.wait_for_timeout(800)
        self.assertEqual(len(pending), 1)
        self.assertIn('Saving to server', status.get_attribute('aria-label'))
        self.assertEqual(status.inner_text(),'Saving…')
        pending[0].continue_()
        self.page.wait_for_function("() => document.querySelector('.wiki-save-status').textContent.trim() === 'Saved'")
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.assertTrue(status.is_visible())

    def test_markdown_tables_sort_without_modifying_saved_content(self):
        content = '| Name | Count |\n| --- | ---: |\n| Zebra | 10 |\n| **apple** | 2 |\n| Apple | 2 |\n| Banana | -1 |\n| Empty | |\n\n| Other |\n| --- |\n| Unchanged |'
        self.editor.fill(content)
        self.page.get_by_role('button', name='Save', exact=True).click()
        tables = self.page.locator('#article-top table')
        tables.first.wait_for(state='visible')
        def names():
            return tables.first.locator('tbody tr td:first-child').all_text_contents()
        self.assertEqual(names(), ['Zebra', 'apple', 'Apple', 'Banana', 'Empty'])
        tables.first.get_by_role('button', name='Sort Count ascending', exact=True).click()
        self.assertEqual(names(), ['Banana', 'apple', 'Apple', 'Zebra', 'Empty'])
        self.assertEqual(tables.first.locator('th').nth(1).get_attribute('aria-sort'), 'ascending')
        tables.first.get_by_role('button', name='Sort Count descending', exact=True).focus()
        self.page.keyboard.press('Enter')
        self.assertEqual(names(), ['Zebra', 'apple', 'Apple', 'Banana', 'Empty'])
        self.page.set_viewport_size({'width': 390, 'height': 844})
        tables.first.get_by_role('button', name='Sort Name ascending', exact=True).click()
        self.assertEqual(names(), ['apple', 'Apple', 'Banana', 'Empty', 'Zebra'])
        self.assertEqual(tables.first.locator('th').nth(1).get_attribute('aria-sort'), 'none')
        self.assertEqual(tables.first.locator('strong').inner_text(), 'apple')
        self.assertEqual(tables.nth(1).locator('tbody').inner_text(), 'Unchanged')
        self.assertEqual(self.client.get('/tools/wiki/api/pages/scroll-test').get_json()['page']['content'], content)

    def test_inline_text_colors_render_safely_and_survive_save_reload(self):
        from playwright.sync_api import expect
        content=('Plain <span style="color:#e57373">Rose text</span> and <span style="color:blue">Blue text</span>.\n\n'
                 '<span style="color:rgb(12, 34, 56)">RGB text</span> <span style="color:hsl(120, 100%, 50%)">HSL text</span>\n\n'
                 '| Task | State |\n| --- | --- |\n| <span style="color:royalblue">Blue cell</span> | [x] |\n\n'
                 '<span style="position:fixed; color:red; background-image:url(/color-tracker); font-size:90px" onmouseover="window.colorInjected=true">Safe red</span>\n\n'
                 '<span style="color:var(--custom)">Invalid color</span>\n\n'
                 '`<span style="color:red">Code example</span>` and $x^2$.')
        requests=[];self.page.on('request',lambda r:requests.append(r.url) if 'color-tracker' in r.url else None)
        self.editor.fill(content);self.page.get_by_role('button',name='Preview',exact=True).click()
        article=self.page.locator('#article-top')
        for text,color in [('Rose text','rgb(229, 115, 115)'),('Blue text','rgb(0, 0, 255)'),('RGB text','rgb(12, 34, 56)'),('HSL text','rgb(0, 255, 0)'),('Blue cell','rgb(65, 105, 225)'),('Safe red','rgb(255, 0, 0)')]:
            expect(article.get_by_text(text,exact=True)).to_have_css('color',color)
        safe=article.get_by_text('Safe red',exact=True);expect(safe).to_have_css('position','static');expect(safe).to_have_css('background-image','none');safe.hover()
        self.assertFalse(self.page.evaluate('Boolean(window.colorInjected)'))
        self.assertIsNone(article.get_by_text('Invalid color',exact=True).get_attribute('style'))
        expect(article.locator('table').get_by_role('checkbox')).to_be_checked();expect(article.locator('code')).to_contain_text('<span style="color:red">')
        expect(article.locator('.katex')).to_be_visible();self.assertEqual(requests,[])
        self.page.get_by_role('button',name='Save',exact=True).click();expect(self.page.get_by_role('button',name='Read',exact=True)).to_have_attribute('aria-pressed','true');self.page.reload()
        expect(self.page.get_by_role('button',name='Read',exact=True)).to_have_attribute('aria-pressed','true')
        expect(article.get_by_text('Rose text',exact=True)).to_be_visible()
        expect(article.get_by_text('Rose text',exact=True)).to_have_css('color','rgb(229, 115, 115)')
        self.page.screenshot(path='/tmp/wiki-colors-read.png',full_page=True)
        self.assertEqual(self.client.get('/tools/wiki/api/pages/scroll-test').get_json()['page']['content'],content)

    def test_text_color_picker_wraps_selection_on_desktop_and_phone(self):
        from playwright.sync_api import expect
        for width in (1440,390):
            self.page.set_viewport_size({'width':width,'height':900})
            if not self.editor.is_visible():self.page.get_by_role('button',name='Edit',exact=True).click()
            self.editor.fill('Alpha bravo omega')
            self.editor.evaluate('el=>{el.focus();el.setSelectionRange(6,11)}')
            self.page.get_by_role('button',name='Text color',exact=True).click()
            picker=self.page.get_by_label('Choose text color',exact=True)
            picker.fill('#33aa88')
            self.page.screenshot(path=f'/tmp/wiki-colors-picker-{width}.png',full_page=True)
            self.page.get_by_role('button',name='Apply color',exact=True).click()
            expect(self.editor).to_be_focused();expect(self.editor).to_have_value('Alpha <span style="color:#33aa88">bravo</span> omega')
            self.page.get_by_role('button',name='Undo',exact=True).click();expect(self.editor).to_have_value('Alpha bravo omega')
            self.page.get_by_role('button',name='Redo',exact=True).click();expect(self.editor).to_have_value('Alpha <span style="color:#33aa88">bravo</span> omega')
            self.page.get_by_role('button',name='Preview',exact=True).click()
            expect(self.page.locator('#article-top').get_by_text('bravo',exact=True)).to_have_css('color','rgb(51, 170, 136)')
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'),width)
            self.page.get_by_role('button',name='Save',exact=True).click();expect(self.page.get_by_role('button',name='Read',exact=True)).to_have_attribute('aria-pressed','true')

    def test_table_checkboxes_render_in_preview_and_saved_page_without_changing_source(self):
        from playwright.sync_api import expect
        content = ('| Task | State |\n| --- | --- |\n'
                   '| Pending | [ ] |\n| Done | [x] complete |\n| Bold | **[X]** |\n'
                   '| Literal | `[ ]` and \\[x] and [ ](https://example.com) |\n\n'
                   '[ ] | Task\n--- | ---\n[x] | No outer pipes\n\n'
                   'Prose [ ] stays literal.\n\n<script>window.checkboxInjected=true</script>')
        self.editor.fill(content)
        self.page.get_by_role('button', name='Preview', exact=True).click()
        table = self.page.locator('#article-top table').first
        boxes = table.get_by_role('checkbox')
        expect(boxes).to_have_count(3)
        expect(boxes.nth(0)).not_to_be_checked()
        expect(boxes.nth(1)).to_be_checked()
        expect(boxes.nth(2)).to_be_checked()
        for box in boxes.all(): expect(box).to_be_disabled()
        expect(table.locator('code')).to_have_text('[ ]')
        expect(self.page.locator('#article-top table').nth(1).get_by_role('checkbox')).to_have_count(2)
        self.page.get_by_role('button', name='Save', exact=True).click()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        self.page.reload()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(boxes).to_have_count(3)
        self.assertFalse(self.page.evaluate('Boolean(window.checkboxInjected)'))
        expect(self.page.locator('#article-top script')).to_have_count(0)
        self.assertEqual(self.client.get('/tools/wiki/api/pages/scroll-test').get_json()['page']['content'], content)
        for width in (390, 900, 1440):
            self.page.set_viewport_size({'width': width, 'height': 900})
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), width)

    def test_table_tools_insert_checkbox_at_caret(self):
        from playwright.sync_api import expect
        content = '| Task | Done |\n| --- | --- |\n| Review |  |'
        self.editor.fill(content)
        caret = content.rindex('  |') + 1
        self.editor.evaluate('(e,at)=>{e.focus();e.setSelectionRange(at,at)}', caret)
        self.page.get_by_role('button', name='Insert checkbox', exact=True).click()
        expect(self.editor).to_be_focused()
        expect(self.editor).to_have_value(content[:caret] + '[ ] ' + content[caret:])
        self.page.get_by_role('button', name='Save', exact=True).click()
        expect(self.page.locator('#article-top table').get_by_role('checkbox')).to_have_count(1)

    def test_phone_checkbox_insertion_autosave_and_save_keep_page_context(self):
        from playwright.sync_api import expect
        self.page.set_viewport_size({'width': 390, 'height': 844})
        content = '| Task | Done |\n| --- | --- |\n| Phone review |  |'
        self.editor.fill(content)
        caret = content.rindex('  |') + 1
        self.editor.evaluate('(e,at)=>{e.focus();e.setSelectionRange(at,at)}', caret)
        self.page.get_by_role('button', name='Insert', exact=True).click()
        self.page.get_by_role('textbox', name='Find an element, macro, or template').fill('Checkbox')
        self.page.get_by_role('button', name='Checkbox Elements', exact=True).click()
        expect(self.editor).to_have_value(content[:caret] + '[ ] ' + content[caret:])
        self.page.wait_for_function("document.querySelector('.wiki-save-status').textContent.trim() === 'Saved'")
        expect(self.page.get_by_role('button', name='Edit', exact=True)).to_have_attribute('aria-pressed', 'true')
        self.page.get_by_role('button', name='Save', exact=True).click()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(self.page.locator('#article-top')).to_be_focused()
        self.page.reload()
        expect(self.page.get_by_role('button', name='Read', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(self.page.locator('#article-top table').get_by_role('checkbox')).to_have_count(1)
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 390)

    def test_control_hierarchy_has_one_primary_action_and_optional_preview(self):
        from playwright.sync_api import expect
        toolbar=self.page.locator('.wiki-toolbar')
        self.assertEqual(toolbar.locator('button.primary').all_text_contents(), ['Save'])
        modes=self.page.get_by_role('group',name='Page mode')
        expect(modes.get_by_role('button',name='Edit',exact=True)).to_have_attribute('aria-pressed','true')
        expect(toolbar.get_by_role('button',name='Preview',exact=True)).to_have_attribute('aria-pressed','false')
        toolbar.get_by_role('button',name='Preview',exact=True).click()
        expect(toolbar.get_by_role('button',name='Preview',exact=True)).to_have_attribute('aria-pressed','true')
        expect(modes.get_by_role('button',name='Edit',exact=True)).to_have_attribute('aria-pressed','true')
        expect(self.editor).to_be_visible()
        expect(self.page.locator('.wiki-preview-pane')).to_be_visible()
        toolbar.get_by_role('button',name='Preview',exact=True).click()
        for width in (390,900,1440):
            self.page.set_viewport_size({'width':width,'height':900})
            expect(self.editor).to_be_visible()
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'),width)
            self.assertEqual(self.page.get_by_role('toolbar',name='Text formatting').count(),1)
            if os.environ.get('WIKI_HIERARCHY_SCREENSHOTS'):
                folder=Path(os.environ['WIKI_HIERARCHY_SCREENSHOTS']);folder.mkdir(parents=True,exist_ok=True)
                self.page.screenshot(path=str(folder/f'wiki-edit-{width}.png'),full_page=True)
        toolbar.get_by_role('button',name='Save',exact=True).click()
        expect(modes.get_by_role('button',name='Read',exact=True)).to_have_attribute('aria-pressed','true')
        self.assertEqual(toolbar.locator('button.primary').all_text_contents(),['Edit'])
        expect(toolbar.get_by_role('button',name='Preview',exact=True)).to_have_count(0)
        expect(self.page.get_by_role('button',name='Table tools',exact=True)).to_have_count(0)
        if os.environ.get('WIKI_HIERARCHY_SCREENSHOTS'):
            self.page.screenshot(path=str(Path(os.environ['WIKI_HIERARCHY_SCREENSHOTS'])/'wiki-read-1440.png'),full_page=True)

    def test_table_tools_follow_selection_and_insert_is_the_single_insertion_hub(self):
        from playwright.sync_api import expect
        expect(self.page.get_by_role('button',name='Table tools',exact=True)).to_have_count(0)
        expect(self.page.get_by_role('button',name='Insert image',exact=True)).to_have_count(0)
        content='Before\n\n| Name | Value |\n| --- | --- |\n| Example | 1 |\n\nAfter'
        self.editor.fill(content)
        at=content.index('Example')
        self.editor.evaluate('(e,at)=>{e.focus();e.setSelectionRange(at,at)}',at)
        self.editor.press('ArrowRight')
        expect(self.page.get_by_role('button',name='Table tools',exact=True)).to_be_visible()
        expect(self.page.get_by_role('group',name='Table tools',exact=True)).to_be_visible()
        self.assertEqual(self.editor.input_value(),content)
        for width in (1440,390):
            self.page.set_viewport_size({'width':width,'height':900})
            expect(self.page.get_by_role('button',name='Format table',exact=True)).to_be_visible()
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'),width)
        self.page.get_by_role('button',name='Table tools',exact=True).click()
        expect(self.page.get_by_role('group',name='Table tools',exact=True)).to_have_count(0)
        self.page.get_by_role('button',name='Table tools',exact=True).click()
        self.page.get_by_role('button',name='Insert row below',exact=True).click()
        expect(self.editor).to_be_focused()
        self.assertIn('Example',self.editor.input_value())
        self.editor.press('Control+End')
        expect(self.page.get_by_role('button',name='Table tools',exact=True)).to_have_count(0)
        self.page.get_by_role('button',name='Insert',exact=True).click()
        for name in ['Insert link','Insert image','Insert table']:
            expect(self.page.get_by_role('button',name=name,exact=True)).to_be_visible()

    def test_page_management_is_in_more_and_markdown_export_preserves_draft(self):
        from playwright.sync_api import expect
        self.editor.fill('Export the current **draft**')
        self.page.get_by_label('More page actions',exact=True).click()
        with self.page.expect_download() as download:
            self.page.get_by_role('button',name='Export Markdown',exact=True).click()
        result=download.value
        self.assertEqual(result.suggested_filename,'scroll-test.md')
        self.assertEqual(Path(result.path()).read_text(),'Export the current **draft**')
        expect(self.editor).to_have_value('Export the current **draft**')
        self.page.get_by_role('button',name='Read',exact=True).click()
        self.page.get_by_label('More page actions',exact=True).click()
        self.page.get_by_role('button',name='Page settings',exact=True).click()
        dialog=self.page.get_by_role('dialog',name='Page settings',exact=True)
        expect(dialog).to_be_visible()
        dialog.get_by_role('button',name='Close',exact=True).click()
        expect(self.editor).to_be_visible()
        self.page.get_by_label('More page actions',exact=True).click()
        expect(self.page.locator('.wiki-danger-actions').get_by_role('button',name='Trash',exact=True)).to_be_visible()

    def test_sort_triangles_stay_beside_long_headers_on_desktop_and_phone(self):
        self.editor.fill('| **A long column heading** | Another long column heading |\n| --- | --- |\n| B | 10 |\n| A | 2 |')
        self.page.get_by_role('button', name='Save', exact=True).click()
        table = self.page.locator('#article-top table')
        table.wait_for(state='visible')
        for width in (1440, 390):
            self.page.set_viewport_size({'width': width, 'height': 844})
            for header in table.locator('th').all():
                label = header.locator('.wiki-table-heading-label').bounding_box()
                button = header.get_by_role('button').bounding_box()
                self.assertAlmostEqual(label['y'] + label['height'] / 2, button['y'] + button['height'] / 2, delta=1)
                self.assertGreaterEqual(button['x'], label['x'] + label['width'])
                self.assertEqual(header.locator('svg').count(), 2)
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), width)
        button = table.get_by_role('button', name='Sort A long column heading ascending', exact=True)
        button.click()
        self.assertEqual(table.locator('th').first.locator('svg.active path').get_attribute('d'), 'M5 0 10 6H0Z')
        table.get_by_role('button', name='Sort A long column heading descending', exact=True).click()
        self.assertEqual(table.locator('th').first.locator('svg.active path').get_attribute('d'), 'M0 0H10L5 6Z')
