# /// script
# dependencies = ["openai-chatkit==1.6.6"]
# ///
"""Single-user, in-memory test of the ChatKit server protocol, with fixture data."""
import asyncio
import json
import subprocess
from chatkit.server import ChatKitServer, stream_widget
from chatkit.store import Store
from chatkit.types import Page
from chatkit.widgets import WidgetTemplate


class TestStore(Store):
    def __init__(self):
        self.threads, self.items = {}, {}

    async def save_thread(self, thread, context):
        self.threads[context, thread.id] = thread

    async def load_thread(self, thread_id, context):
        return self.threads[context, thread_id]

    async def add_thread_item(self, thread_id, item, context):
        self.items.setdefault((context, thread_id), {})[item.id] = item

    save_item = add_thread_item

    async def load_thread_items(self, thread_id, after, limit, order, context):
        items = list(self.items[context, thread_id].values())
        return Page(data=(items if order == 'asc' else items[::-1])[:limit])

    async def unsupported(self, *args, **kwargs):
        raise NotImplementedError

    load_item = delete_thread_item = delete_thread = load_threads = unsupported
    load_attachment = save_attachment = delete_attachment = unsupported


class Probe(ChatKitServer):
    async def respond(self, thread, input_user_message, context):
        song = json.loads(subprocess.check_output(['node', 'probe.mjs']))
        widget = WidgetTemplate({
            'name': 'album', 'version': '1.0',
            'template': """{"type":"Card","children":[
                {"type":"Title","value":{{ album | tojson }}},
                {"type":"Text","value":{{ artist | tojson }}},
                {"type":"Button","label":{{ title | tojson }},
                 "onClickAction":{"type":"music.open","payload":{"id":"fixture"}}}
            ]}"""
        }).build(song)
        async for e in stream_widget(thread, widget):
            yield e


async def main():
    store = TestStore()
    req = {'type': 'threads.create', 'params': {'input': {
        'content': [{'type': 'input_text', 'text': '¿De qué álbum es In The Zone?'}],
        'attachments': [], 'inference_options': {}}}}
    result = await Probe(store).process(json.dumps(req), 'fixture')
    events = [json.loads(chunk.removeprefix(b'data: ')) async for chunk in result]
    thread = events[0]['thread']['id']
    read = {'type': 'threads.get_by_id', 'params': {'thread_id': thread}}
    reopened = await Probe(store).process(json.dumps(read), 'fixture')
    data = json.loads(reopened.json)['items']['data']
    card = next(item['widget'] for item in data if item['type'] == 'widget')
    assert card['children'][0]['value'] == 'Mr. Foolish'
    assert card['children'][2]['onClickAction']['type'] == 'music.open'
    print('ChatKit thread created and reloaded from memory with album card and action')


asyncio.run(main())
