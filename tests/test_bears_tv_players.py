import importlib.util
import json
import unittest
from pathlib import Path
from urllib.parse import quote

REPO = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location('bears_tv_players', REPO / 'scripts' / 'tag-bears-tv-players.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

PLAYERS, STAFF_ONLY = module.load_dictionary(str(REPO))
RULES = module.compile_rules(PLAYERS)
SPELLINGS = {sp for info in PLAYERS.values() for sp in info['names']}


class BearsTvPlayerMatcher(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (REPO / 'index.html').read_text(encoding='utf-8')
        jersey = module.template_json(cls.html, 'jersey_number_data')
        cls.jersey_names = {module.norm_name(r['name']) for r in jersey['records']}

    def test_dictionary_is_doosan_only(self):
        for opponent in ['최형우', '나성범', '오지환', '김도영', '원태인', '문동주', '이정후', '양현종', '이대호']:
            self.assertNotIn(opponent, SPELLINGS, opponent)
        for excluded in module.EXCLUDED_NAMES:
            self.assertNotIn(excluded, SPELLINGS, excluded)
        self.assertIn('김택연', SPELLINGS)
        self.assertIn('양의지', SPELLINGS)
        self.assertGreater(len(PLAYERS), 700)

    def test_archive_profile_names_for_foreign_players_merge(self):
        self.assertEqual(PLAYERS['더스틴 니퍼트']['profile'], '더스틴 니퍼트')
        self.assertIn('니퍼트', PLAYERS['더스틴 니퍼트']['names'])
        self.assertNotIn('니퍼트', PLAYERS)
        self.assertEqual(PLAYERS['제이크 케이브']['profile'], '제이크 케이브')
        self.assertIn('케이브', PLAYERS['제이크 케이브']['names'])
        self.assertEqual(PLAYERS['라울 알칸타라']['profile'], '라울 알칸타라')

    def test_highlight_light_and_player_layer_do_not_match(self):
        self.assertEqual(module.match_players('경기 하이라이트 모음', RULES), {})
        self.assertEqual(module.match_players('하이라이트와 허슬 플레이어', RULES), {})
        self.assertNotIn('라이트', SPELLINGS)
        self.assertIn('저스틴 레이어', SPELLINGS)  # the guard keeps 플레이어 from matching him
        self.assertNotIn('공유선', module.match_players('중대공유선배 정진호', RULES))
        self.assertNotIn('다니엘 리오스', module.match_players('볼티모어 올리오스', RULES))
        self.assertIn('다니엘 리오스', module.match_players('다니엘 리오스 입국', RULES))

    def test_two_character_names_need_a_boundary(self):
        self.assertEqual(module.match_players('곽빈이 왔다', RULES), {})
        self.assertIn('곽빈', module.match_players('#곽빈 등장', RULES))
        self.assertIn('곽빈', module.match_players('곽빈 선수', RULES))
        self.assertNotIn('김강', module.match_players('#김강률', RULES))

    def test_default_channel_tag_does_not_tag_every_video(self):
        rows = [{'tags': ['두산베어스', '이승엽']} for _ in range(5)] + [{'tags': ['김택연']}]
        default = module.default_channel_tags(rows, 3)
        self.assertEqual(default, {'두산베어스', '이승엽'})
        title = '새 시즌 영상'
        text = module.build_text(title, rows[0], default)
        self.assertEqual(module.match_players(text, RULES), {})
        # 이승엽 in a title is still a real mention
        self.assertIn('이승엽', module.match_players(module.build_text('이승엽 감독 인터뷰', rows[0], default), RULES))

    def test_sooni_nickname_is_park_junsun_only_from_2025(self):
        self.assertEqual(module.nickname_hits('순이의 홈런', '2025-06-30').get('박준순'), [0, 1])
        self.assertIn('박준순', module.nickname_hits('찬순이의 연이은 득점', '2026-04-10'))
        self.assertIn('박준순', module.nickname_hits('지식 배틀 석이 vs 순이?!', '2025-07-21'))
        self.assertEqual(module.nickname_hits('순이의 홈런', '2024-12-31'), {})
        self.assertEqual(module.nickname_hits('콩순이 트레이드', '2025-02-20'), {})
        self.assertEqual(module.nickname_hits('인순이 노래', '2025-02-20'), {})
        self.assertEqual(module.nickname_hits('럽순이', '2025-02-20'), {})
        self.assertEqual(module.nickname_hits('순이익 분배', '2025-02-20'), {})

    def test_junior_and_futures_allstar_overrides_and_2026_allstar_defaults(self):
        self.assertEqual(module.MANUAL_OVERRIDES['AdCw7EFYpbk'], [
            '이영하', '이하민', '이한나', '박찬호', '박새얀', '박이얀',
            '양의지', '양소윤', '양소율', '정수빈', '정은우', '박하솜'])
        self.assertEqual(module.MANUAL_OVERRIDES['a-mBomxCTHo'], ['박민준', '최주형', '심건보', '김주오', '김재호', '정수빈'])
        rows = json.loads((REPO / 'data' / 'bears-tv' / '2026.json').read_text(encoding='utf-8'))
        by_id = {row[0]: row for row in rows}
        self.assertEqual(by_id['AdCw7EFYpbk'][5], module.MANUAL_OVERRIDES['AdCw7EFYpbk'])
        self.assertEqual(by_id['a-mBomxCTHo'][5], module.MANUAL_OVERRIDES['a-mBomxCTHo'])
        for row in rows:
            title = module.nfc(row[3])
            if '올스타' in title and '주니어' not in title and '퓨처스' not in title:
                self.assertEqual(len(row), 6, row[0])
                for name in module.ALLSTAR_2026_DEFAULT:
                    self.assertIn(name, row[5], row[0])

    def test_doopamine_match_and_small_manual_tags(self):
        self.assertEqual(len(module.DOOPAMINE_MATCH_2026_ROSTER), 36)
        self.assertIn('더스틴 니퍼트', module.DOOPAMINE_MATCH_2026_ROSTER)
        self.assertEqual(module.MANUAL_OVERRIDES['Wb_FNlbAkBo'], ['호세 수아레즈'])
        self.assertEqual(module.MANUAL_OVERRIDES['d_4_OyekjDw'], ['곽빈'])
        self.assertEqual(module.MANUAL_OVERRIDES['UqwwdWU4WXY'], ['김대한', '전다민'])
        self.assertEqual(module.MANUAL_OVERRIDES['lSa4ku_h7Aw'], ['임종성'])
        self.assertEqual(module.MANUAL_OVERRIDES['Am_smTHK2H0'], ['김동준'])
        new_year = ['박준순', '이병헌', '김동주', '김영현', '김주오', '김대한', '최종인', '김택연', '김정우', '강태완', '곽빈', '김민석', '윤준호', '김인태']
        self.assertEqual(module.MANUAL_OVERRIDES['0WTuUro9ruc'], new_year)
        rows2027 = json.loads((REPO / 'data' / 'bears-tv' / '2027.json').read_text(encoding='utf-8'))
        self.assertEqual({row[0]: row for row in rows2027}['0WTuUro9ruc'][5], new_year)
        self.assertEqual(module.nfc({row[0]: row for row in rows2027}['0WTuUro9ruc'][3]), '두산베어스 선수단의 2027 새해 인사 도착❤️')
        rows = json.loads((REPO / 'data' / 'bears-tv' / '2026.json').read_text(encoding='utf-8'))
        by_id = {row[0]: row for row in rows}
        for vid, names in (('Wb_FNlbAkBo', ['호세 수아레즈']), ('d_4_OyekjDw', ['곽빈']),
                           ('UqwwdWU4WXY', ['김대한', '전다민']), ('lSa4ku_h7Aw', ['임종성']), ('Am_smTHK2H0', ['김동준'])):
            self.assertEqual(by_id[vid][5], names, vid)
        self.assertEqual(by_id['7IkbFFBj2jI'][5], module.MANUAL_OVERRIDES['7IkbFFBj2jI'])
        for row in rows:
            if '두파민' in module.nfc(row[3]):
                self.assertEqual(len(row), 6, row[0])
                for name in module.DOOPAMINE_MATCH_2026_ROSTER:
                    self.assertIn(name, row[5], row[0])
                self.assertLessEqual(len(row[5]), 40, row[0])

    def test_gongpo_chejo_2027_override(self):
        expected = ['이병헌', '김택연', '이영하', '최민석', '최승용', '윤태호']
        self.assertEqual(module.MANUAL_OVERRIDES['p1sgiLtWygw'], expected)
        rows2027 = json.loads((REPO / 'data' / 'bears-tv' / '2027.json').read_text(encoding='utf-8'))
        self.assertEqual(rows2027[0][0], 'p1sgiLtWygw')
        self.assertEqual(rows2027[0][1:5], ['2027-01-02', '18:00', '🔥웃지 않으면 끝나지 않는 공포의 체조🔥 [베어스티비]', 'other'])
        self.assertEqual(rows2027[0][5], expected)
        self.assertEqual(rows2027[0][5], module.MANUAL_OVERRIDES['ElCf2xbG1Io'])

    def test_archive_data_uses_archive_profile_names(self):
        index = json.loads((REPO / 'data' / 'bears-tv' / 'index.json').read_text(encoding='utf-8'))
        tagged = 0
        names = set()
        for year in index['years']:
            rows = json.loads((REPO / 'data' / 'bears-tv' / f'{year}.json').read_text(encoding='utf-8'))
            for row in rows:
                self.assertIn(len(row), (5, 6))
                if len(row) == 6:
                    tagged += 1
                    self.assertEqual(len(row[5]), len(set(row[5])))
                    names.update(row[5])
        self.assertEqual(tagged, index['playerTaggedCount'])
        self.assertNotIn('라이트', names)
        self.assertNotIn('레이어', names)
        # every chip opens #/numbers?player=<name>, so the name must exist in the number archive —
        # except the 주니어 올스타 baby names, which render as plain (non-clickable) chips.
        baby_names = {'이하민', '이한나', '박새얀', '박이얀', '양소윤', '양소율', '정은우', '박하솜'}
        no_profile = sorted(n for n in names if n not in self.jersey_names)
        self.assertTrue(set(no_profile) <= baby_names | {'제러드', '호세 수아레즈'}, no_profile)
        self.assertEqual(set(no_profile), baby_names | {'제러드', '호세 수아레즈'}, no_profile)
        self.assertEqual(quote('양의지'), '%EC%96%91%EC%9D%98%EC%A7%80')


if __name__ == '__main__':
    unittest.main()
