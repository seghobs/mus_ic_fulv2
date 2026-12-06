import unittest
from unittest.mock import patch
from flask import Flask
from routes.musicful_features import features_bp


class ProductionTests(unittest.TestCase):
    def setUp(self):
        app = Flask(__name__)
        app.register_blueprint(features_bp)
        self.client = app.test_client()
        p = patch('routes.musicful_features.account_scope', return_value='account-a')
        p.start()
        self.addCleanup(p.stop)

    def post(self, kind, **data):
        return self.client.post('/api/features/production/' + kind, json={'account': 'account-a', **data})

    def test_account_mismatch_never_submits(self):
        with patch('routes.musicful_features.call_service') as call:
            self.assertEqual(self.post('basic', account='account-b').status_code, 400)
            call.assert_not_called()

    def test_basic_payload_and_task_ids(self):
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['s-1', 's-2']}) as call:
            r = self.post('basic', description='Soft piano', mv='v5.5', instrumental=True)
            self.assertEqual(r.json['song_ids'], ['s-1', 's-2'])
            self.assertEqual(call.call_args.kwargs['json']['instrumental'], 1)
            self.assertEqual(call.call_args.kwargs['expected_scope'], 'account-a')

    def test_sounds_are_nested_and_limits_reject_before_call(self):
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['s']}) as call:
            self.assertEqual(self.post('sounds', description='Rain', sound_type='loop', bpm=90).status_code, 200)
            self.assertEqual(call.call_args.kwargs['json']['sound']['bpm'], 90)
            call.reset_mock()
            for bpm in [-1, 301, '80', True]:
                self.assertEqual(self.post('sounds', description='Rain', bpm=bpm).status_code, 400)
            call.assert_not_called()

    def test_mashup_returns_text_without_creating_song(self):
        with patch('routes.musicful_features.call_service', return_value={'mashup_lyrics': 'Combined'}) as call:
            self.assertEqual(self.post('mashup', lyrics_a='A', lyrics_b='B').json['lyrics'], 'Combined')
            self.assertEqual(call.call_count, 1)

    def test_replace_uses_form_encoding_and_validates_range(self):
        fields = dict(song_id='s', mv='v5.5', lyrics='New verse', full_lyrics='Full song', start=2, end=20)
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['r']}) as call:
            self.assertEqual(self.post('replace', **fields).status_code, 200)
            self.assertEqual(call.call_args.kwargs['data']['action'], 'replace_section')
            call.reset_mock()
            for start, end in [(20, 2), (-1, 20), (2, 2), (True, 20), (0, float('inf'))]:
                self.assertEqual(self.post('replace', **{**fields, 'start': start, 'end': end}).status_code, 400)
            call.assert_not_called()

    def test_merge_has_source_clip_and_concat_action(self):
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['r']}) as call:
            self.assertEqual(self.post('merge', song_id='extended-song', mv='v5.5').status_code, 200)
            self.assertEqual(call.call_args.kwargs['data']['continue_clip_id'], 'extended-song')
            self.assertEqual(call.call_args.kwargs['data']['action'], 'concat')

    def test_extend_uses_source_uuid_and_milliseconds(self):
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['extension']}) as call:
            r = self.post('extend', song_id='source-uuid', continue_at=12.125, mv='v5.5', lyrics='New verse')
            self.assertEqual(r.json['song_ids'], ['extension'])
            self.assertTrue(call.call_args.args[1].endswith('/v2/advanced/text-to-song'))
            self.assertEqual(call.call_args.kwargs['json']['continue_clip_id'], 'source-uuid')
            self.assertEqual(call.call_args.kwargs['json']['continue_at'], 12125)
            self.assertEqual(self.post('extend', song_id='source-uuid', continue_at=-1, mv='v5.5').status_code, 400)
            self.assertEqual(call.call_count, 1)

    def test_vocal_and_instrumental_actions_use_existing_task_response(self):
        with patch('routes.musicful_features.call_service', return_value={'song_ids': ['variant']}) as call:
            self.assertEqual(self.post('add_vocals', song_id='song', mv='v5.5').status_code, 400)
            call.assert_not_called()
            for kind, lyrics, instrumental in [('add_vocals', 'Verse', 0), ('add_instrumental', '', 1)]:
                self.assertEqual(self.post(kind, song_id='song', mv='v5.5', lyrics=lyrics).json['song_ids'], ['variant'])
                payload = call.call_args.kwargs['json']
                self.assertEqual(payload['action'], kind)
                self.assertEqual(payload['instrumental'], instrumental)

    def test_song_actions_use_numeric_id_and_bound_account(self):
        with patch('routes.musicful_features.call_service') as call:
            self.assertEqual(self.client.put('/api/features/song/123', json={'account': 'other', 'title': 'New'}).status_code, 400)
            call.assert_not_called()
            response = self.client.put('/api/features/song/123', json={'account': 'account-a', 'title': 'New'})
            self.assertEqual(response.status_code, 200)
            self.assertTrue(call.call_args.args[1].endswith('/v1/song/123'))
            self.assertEqual(call.call_args.kwargs['files'], {'title': (None, 'New')})
            self.client.put('/api/features/song/123', json={'account': 'account-a', 'favorite': True})
            self.assertEqual(call.call_args.kwargs['json'], {'id': '123'})
            self.client.put('/api/features/song/123', json={'account': 'account-a', 'favorite': False})
            self.assertEqual(call.call_args.args[0], 'DELETE')

    def test_playlist_pages_only_expose_song_titles(self):
        with patch('routes.musicful_features.call_service', return_value={
            'list': [{'title': 'Track', 'private_field': 'value'}], 'total_pages': 2
        }) as call:
            response = self.client.get('/api/features/playlist/abc/songs?page=2')
            self.assertEqual(response.json, {'items': [{'title': 'Track'}], 'page': 2, 'has_more': False})
            self.assertTrue(call.call_args.args[1].endswith('/v1/playlist/abc/songs'))

    def test_stem_separation_returns_two_https_tracks_and_checks_account(self):
        path = '/api/features/stems/song-uuid'
        tracks = {'vocals': 'https://files.topmediai.com/voice.wav',
                  'background': 'https://files.topmediai.com/music.wav'}
        with patch('routes.musicful_features.call_service', return_value=tracks) as call:
            self.assertEqual(self.client.post(path, json={'account': 'other'}).status_code, 400)
            call.assert_not_called()
            response = self.client.post(path, json={'account': 'account-a'})
            self.assertEqual(response.json['tracks'], tracks)
            self.assertTrue(call.call_args.args[1].endswith('/v1/song-uuid/vocal-remover'))
            self.assertEqual(call.call_args.kwargs['expected_scope'], 'account-a')
            call.return_value = {'vocals': tracks['vocals']}
            self.assertEqual(self.client.post(path, json={'account': 'account-a'}).status_code, 502)

    def test_soundtrack_compresses_before_generation(self):
        with patch('routes.musicful_features.call_service', side_effect=[{'compressed_video_url': 'https://cdn.example/small.mp4'}, {'song_ids': ['r']}]) as call:
            self.assertEqual(self.post('soundtrack', video_url='https://cdn.example/video.mp4').status_code, 200)
            self.assertIn('compress-video', call.call_args_list[0].args[1])
            self.assertEqual(call.call_args_list[1].kwargs['json']['compressed_video_url'], 'https://cdn.example/small.mp4')

    def test_failed_compression_does_not_generate(self):
        with patch('routes.musicful_features.call_service', return_value={}) as call:
            self.assertEqual(self.post('soundtrack', video_url='https://cdn.example/video.mp4').status_code, 400)
            self.assertEqual(call.call_count, 1)

    def test_missing_ids_does_not_retry(self):
        with patch('routes.musicful_features.call_service', return_value={}) as call:
            self.assertEqual(self.post('basic', description='Piano', mv='v5.5').status_code, 502)
            self.assertEqual(call.call_count, 1)

    def test_results_are_filtered_and_require_audio_before_ready(self):
        with patch('routes.musicful_features.call_service', return_value={'result': [
                {'song_id': 'a', 'status': 2}, {'song_id': 'b', 'status': 2, 'audio_url': 'encoded'},
                {'song_id': 'unrelated', 'status': 2, 'audio_url': 'encoded'}]}):
            r = self.client.get('/api/features/production/results?account=account-a&ids=a,b')
            self.assertEqual(len(r.json['results']), 2)
            self.assertFalse(r.json['results'][0]['ready'])
            self.assertTrue(r.json['results'][1]['ready'])

    def test_results_accept_numeric_task_id_and_keep_song_uuid(self):
        with patch('routes.musicful_features.call_service', return_value={'result': [
                {'id': '123', 'song_id': 'uuid-a', 'status': 0, 'audio_url': 'encoded'},
                {'id': '999', 'song_id': 'uuid-other', 'status': 0, 'audio_url': 'encoded'}]}):
            r = self.client.get('/api/features/production/results?account=account-a&ids=123')
            self.assertEqual(len(r.json['results']), 1)
            self.assertEqual(r.json['results'][0]['id'], '123')
            self.assertEqual(r.json['results'][0]['song_id'], 'uuid-a')
            self.assertTrue(r.json['results'][0]['ready'])
