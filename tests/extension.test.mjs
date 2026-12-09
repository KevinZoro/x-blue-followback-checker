import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Load UMD-compatible extension modules
const XBF = require(path.join(rootDir, 'src/shared/constants.js'));
const StateMerger = require(path.join(rootDir, 'src/shared/state-merger.js'));
const Exporters = require(path.join(rootDir, 'src/shared/exporters.js'));
const GraphQLParser = require(path.join(rootDir, 'src/shared/graphql-parser.js'));
const DomParser = require(path.join(rootDir, 'src/content/dom-parser.js'));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// ---------- Minimal Mock DOM Node for DomParser Unit Testing ----------
class MockNode {
  constructor(tag, attrs = {}, children = [], text = '') {
    this.nodeType = tag === '#text' ? 3 : 1;
    this.tagName = tag === '#text' ? undefined : tag.toUpperCase();
    this.nodeValue = tag === '#text' ? text : null;
    this.attrs = { ...attrs };
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this._innerHTML = attrs._innerHTML || '';
    for (const c of children) {
      const node = typeof c === 'string' ? new MockNode('#text', {}, [], c) : c;
      node.parentNode = this;
      this.childNodes.push(node);
      if (node.nodeType === 1) this.children.push(node);
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  get textContent() {
    if (this.nodeType === 3) return this.nodeValue || '';
    return this.childNodes.map((c) => c.textContent).join('');
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  matchesSingle(sel) {
    const s = sel.trim();
    if (!s) return false;
    // tag + attr combos used by DomParser
    const tagMatch = s.match(/^([a-z0-9]+)?(.*)$/i);
    const reqTag = tagMatch[1] ? tagMatch[1].toUpperCase() : null;
    let rest = tagMatch[2] || '';
    if (reqTag && this.tagName !== reqTag) return false;

    const attrRegex = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)"(?:\s+i)?)?\]/g;
    let m;
    while ((m = attrRegex.exec(rest)) !== null) {
      const [, attrName, op, expected] = m;
      const actual = this.getAttribute(attrName);
      if (actual === null) return false;
      if (op === '=') {
        if (m[0].includes(' i]')) {
          if (actual.toLowerCase() !== expected.toLowerCase()) return false;
        } else if (actual !== expected) {
          return false;
        }
      } else if (op === '^=') {
        if (!actual.startsWith(expected)) return false;
      } else if (op === '$=') {
        if (!actual.endsWith(expected)) return false;
      } else if (op === '*=') {
        if (!actual.includes(expected)) return false;
      }
    }
    return true;
  }

  matches(selectorList) {
    return selectorList.split(',').some((part) => {
      const tokens = part.trim().split(/\s+/);
      const last = tokens[tokens.length - 1];
      if (!this.matchesSingle(last)) return false;
      if (tokens.length === 1) return true;
      let ancestor = this.parentNode;
      for (let i = tokens.length - 2; i >= 0; i -= 1) {
        let found = false;
        while (ancestor) {
          if (ancestor.matchesSingle(tokens[i])) {
            found = true;
            ancestor = ancestor.parentNode;
            break;
          }
          ancestor = ancestor.parentNode;
        }
        if (!found) return false;
      }
      return true;
    });
  }

  closest(selectorList) {
    let cur = this;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches(selectorList)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelectorAll(selectorList) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.matches(selectorList)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selectorList) {
    return this.querySelectorAll(selectorList)[0] || null;
  }
}

function buildMockUserCell({
  handle,
  name,
  emojiAlt,
  userId,
  followAction = 'follow', // follow | unfollow | cancel | none
  badge = 'blue', // blue | gold | gray | none
  bio = '',
  avatar = 'https://pbs.twimg.com/profile_images/1/a.jpg',
}) {
  const nameChildren = [name];
  if (emojiAlt) {
    nameChildren.push(new MockNode('img', { alt: emojiAlt, src: 'https://abs.twimg.com/emoji/fish.svg' }));
  }

  let badgeNode = null;
  if (badge === 'blue') {
    badgeNode = new MockNode('svg', { 'data-testid': 'icon-verified', _innerHTML: '<path fill="#1d9bf0"/>' });
  } else if (badge === 'gold') {
    badgeNode = new MockNode('svg', { 'data-testid': 'icon-verified', _innerHTML: '<linearGradient id="g"/><path fill="url(#g)"/>' });
  } else if (badge === 'gray') {
    badgeNode = new MockNode('svg', { 'data-testid': 'icon-verified', _innerHTML: '<path fill="#829aab"/>' });
  }

  const headerChildren = [
    new MockNode('a', { href: `/${handle}` }, [
      new MockNode('div', { 'data-testid': `UserAvatar-Container-${handle}` }, [
        new MockNode('img', { src: avatar }),
      ]),
    ]),
    new MockNode('a', { href: `/${handle}` }, [
      new MockNode('div', { dir: 'auto' }, nameChildren),
      ...(badgeNode ? [badgeNode] : []),
    ]),
    new MockNode('span', {}, [`@${handle}`]),
    new MockNode('div', { 'data-testid': 'userFollowIndicator' }, [
      new MockNode('span', {}, ['关注了你']),
    ]),
  ];

  if (followAction !== 'none') {
    headerChildren.push(
      new MockNode('button', { 'data-testid': `${userId}-${followAction}`, 'aria-label': `Follow @${handle}` }, [
        followAction === 'follow' ? '回关' : followAction === 'unfollow' ? '正在关注' : '等待批准',
      ])
    );
  }

  const cellChildren = [new MockNode('div', {}, headerChildren)];
  if (bio) {
    cellChildren.push(new MockNode('div', { dir: 'auto' }, [bio]));
  }

  return new MockNode('div', { 'data-testid': 'UserCell' }, cellChildren);
}

console.log('\n[1] Manifest & Files Verification');

test('manifest.json is valid MV3 and all referenced files exist', () => {
  const manifestPath = path.join(rootDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.side_panel?.default_path);
  assert.ok(manifest.background?.service_worker);

  const filesToCheck = [
    manifest.side_panel.default_path,
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((cs) => cs.js || []),
  ];

  for (const rel of filesToCheck) {
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `Missing file referenced by manifest: ${rel}`);
  }
});

console.log('\n[2] DomParser Tests');

test('parses blue-verified unfollowed user with emoji display name & follow-back bio', () => {
  const cell = buildMockUserCell({
    handle: 'BlueCreator_',
    name: '蓝友示例',
    emojiAlt: '🐟',
    userId: '998877',
    followAction: 'follow',
    badge: 'blue',
    bio: '热爱 AI 创业｜蓝V有关必回！',
  });

  const user = DomParser.parseUserCell(cell, { isVerifiedFollowersPage: true });
  assert.equal(user.handle, 'BlueCreator_');
  assert.equal(user.handleLower, 'bluecreator_');
  assert.equal(user.name, '蓝友示例🐟');
  assert.equal(user.userId, '998877');
  assert.equal(user.followState, 'not_following');
  assert.equal(user.isVerified, true);
  assert.equal(user.badgeType, 'blue');
  assert.equal(user.hasFollowBackIntent, true);
  assert.equal(user.bio, '热爱 AI 创业｜蓝V有关必回！');
});

test('distinguishes gold V, gray V, hidden-verified on /verified_followers, and non-verified on /followers', () => {
  const goldCell = buildMockUserCell({ handle: 'org_v', name: 'Org', userId: '1', badge: 'gold' });
  const grayCell = buildMockUserCell({ handle: 'gov_v', name: 'Gov', userId: '2', badge: 'gray' });
  const hiddenCell = buildMockUserCell({ handle: 'hidden_v', name: 'Hidden', userId: '3', badge: 'none' });

  assert.equal(DomParser.parseUserCell(goldCell, { isVerifiedFollowersPage: true }).badgeType, 'gold');
  assert.equal(DomParser.parseUserCell(grayCell, { isVerifiedFollowersPage: true }).badgeType, 'gray');

  const hiddenOnVerified = DomParser.parseUserCell(hiddenCell, { isVerifiedFollowersPage: true });
  assert.equal(hiddenOnVerified.isVerified, true);
  assert.equal(hiddenOnVerified.badgeType, 'verified_hidden');

  const plainOnFollowers = DomParser.parseUserCell(hiddenCell, { isVerifiedFollowersPage: false, isFollowersPage: true });
  assert.equal(plainOnFollowers.isVerified, false);
  assert.equal(plainOnFollowers.badgeType, 'none');
});

test('excludes sidebar "Who to follow" UserCells from timeline cells', () => {
  const timelineCell = buildMockUserCell({ handle: 'real_follower', name: 'Real', userId: '11' });
  const sidebarCell = buildMockUserCell({ handle: 'suggested_spam', name: 'Suggested', userId: '22' });

  const doc = new MockNode('div', {}, [
    new MockNode('div', { 'data-testid': 'primaryColumn' }, [
      new MockNode('section', {}, [timelineCell]),
    ]),
    new MockNode('aside', { 'aria-label': 'Who to follow' }, [sidebarCell]),
  ]);

  const cells = DomParser.getTimelineUserCells(doc);
  assert.equal(cells.length, 1);
  assert.equal(DomParser.parseUserCell(cells[0], { isVerifiedFollowersPage: true }).handle, 'real_follower');
});

test('detects logged-in handle from sidebar profile link', () => {
  const doc = new MockNode('div', {}, [
    new MockNode('a', { 'data-testid': 'AppTabBar_Profile_Link', href: '/demo_creator' }, ['Profile']),
  ]);
  assert.equal(DomParser.detectLoggedInHandle(doc, '/home'), 'demo_creator');
});

console.log('\n[3] StateMerger & Live Sync Tests');

test('merges first full scan, subsequent quick scan NEW tagging, mutual auto-move, ignore & live sync', () => {
  // Scan 1: Full scan finds alice and bob unfollowed
  const scan1 = StateMerger.mergeScanResult(null, {
    accountHandle: 'demo_creator',
    scanMode: 'full',
    scanSource: 'verified_followers',
    partial: false,
    totalScanned: 200,
    mutualCount: 198,
    unfollowedUsers: [
      { handle: 'Alice', handleLower: 'alice', name: 'Alice', badgeType: 'blue', followState: 'not_following' },
      { handle: 'Bob', handleLower: 'bob', name: 'Bob', badgeType: 'blue', followState: 'not_following' },
    ],
    mutualHandles: ['charlie'],
    scannedAt: 1000,
  });

  assert.equal(scan1.unfollowedUsers.length, 2);
  assert.equal(scan1.unfollowedUsers[0].isNew, false); // first scan has no previous diff

  // User ignores Bob
  const afterIgnore = StateMerger.toggleIgnoreUser(scan1, 'bob');
  assert.equal(afterIgnore.unfollowedCount, 1); // only Alice actionable

  // Scan 2: Quick scan sees new unfollowed user Dave, and Alice is now confirmed mutual!
  const scan2 = StateMerger.mergeScanResult(afterIgnore, {
    accountHandle: 'demo_creator',
    scanMode: 'quick',
    scanSource: 'verified_followers',
    partial: false,
    totalScanned: 50,
    mutualCount: 49,
    unfollowedUsers: [
      { handle: 'Dave', handleLower: 'dave', name: 'Dave', badgeType: 'blue', followState: 'not_following' },
    ],
    mutualHandles: ['alice'],
    scannedAt: 2000,
  });

  // Dave is at top & tagged NEW; Alice moved to followedBackMap; Bob preserved (and still ignored)
  assert.equal(scan2.unfollowedUsers[0].handleLower, 'dave');
  assert.equal(scan2.unfollowedUsers[0].isNew, true);
  assert.ok(scan2.followedBackMap.alice, 'Alice should be moved to followedBackMap');
  assert.ok(scan2.ignoredMap.bob, 'Bob should remain ignored');
  assert.equal(scan2.unfollowedCount, 1); // only Dave actionable

  // Live follow-back event when user clicks Follow on Dave's profile
  const afterFollowDave = StateMerger.applyFollowStateChange(scan2, 'Dave', true);
  assert.equal(afterFollowDave.changed, true);
  assert.equal(afterFollowDave.state.unfollowedCount, 0);
  assert.ok(afterFollowDave.state.followedBackMap.dave);
});

console.log('\n[4] Exporters Tests');

test('exports CSV (with UTF-8 BOM & escaping), Markdown (pipe escaping), and JSON cleanly', () => {
  const sampleUsers = [
    {
      name: '测试, "蓝友" | AI',
      handle: 'blue_friend',
      badgeType: 'blue',
      isVerified: true,
      followState: 'not_following',
      followersCount: 12800,
      followingCount: 456,
      isNew: true,
      hasFollowBackIntent: true,
      url: 'https://x.com/blue_friend',
      bio: 'Line1\nLine2 | 互关',
    },
  ];
  const acc = { handle: 'demo_creator', lastScanAt: 1700000000000, totalScanned: 100, mutualCount: 99 };

  const csv = Exporters.exportToCsv(sampleUsers);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM');
  assert.ok(csv.includes('"测试, ""蓝友"" | AI"'), 'CSV should escape quotes and commas');
  assert.ok(csv.includes(',12800,456,'), 'CSV should include follower/following counts');

  const md = Exporters.exportToMarkdown(acc, sampleUsers, '待回关蓝朋友');
  assert.ok(md.includes('测试, "蓝友" \\| AI'), 'Markdown should escape pipe characters');
  assert.ok(md.includes('[@blue_friend](https://x.com/blue_friend)'));
  assert.ok(md.includes('| 12800 |'));

  const json = JSON.parse(Exporters.exportToJson(acc, sampleUsers));
  assert.equal(json.account, '@demo_creator');
  assert.equal(json.users.length, 1);
  assert.equal(json.users[0].handle, '@blue_friend');
  assert.equal(json.users[0].followersCount, 12800);
});

console.log('\n[5] GraphQLParser & v2.0 Helpers Tests');

test('parses both classic legacy and newer core/relationship_perspectives GraphQL responses', () => {
  const payload = {
    data: {
      user: {
        result: {
          timeline: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [
                    {
                      entryId: 'user-101',
                      content: {
                        itemContent: {
                          user_results: {
                            result: {
                              __typename: 'User',
                              rest_id: '101',
                              is_blue_verified: true,
                              core: { name: 'Modern Blue', screen_name: 'modern_blue' },
                              avatar: { image_url: 'https://pbs.twimg.com/profile_images/101.jpg' },
                              relationship_perspectives: { following: false, followed_by: true },
                              legacy: {
                                description: 'AI builder | 互关必回',
                                followers_count: 15200,
                                friends_count: 880,
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      entryId: 'user-102',
                      content: {
                        itemContent: {
                          user_results: {
                            result: {
                              __typename: 'User',
                              rest_id: '102',
                              is_blue_verified: false,
                              legacy: {
                                name: 'Gold Corp',
                                screen_name: 'gold_corp',
                                verified_type: 'Business',
                                following: true,
                                followed_by: true,
                                followers_count: 500000,
                                friends_count: 12,
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      entryId: 'cursor-bottom-1',
                      content: {
                        cursorType: 'Bottom',
                        value: '1729999999|99999',
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  };

  const parsed = GraphQLParser.parseFollowersResponse(payload, { isVerifiedFollowersSource: true });
  assert.equal(parsed.hasTimeline, true);
  assert.equal(parsed.users.length, 2);
  assert.equal(parsed.bottomCursor, '1729999999|99999');

  const u1 = parsed.users[0];
  assert.equal(u1.handle, 'modern_blue');
  assert.equal(u1.userId, '101');
  assert.equal(u1.followState, 'not_following');
  assert.equal(u1.badgeType, 'blue');
  assert.equal(u1.followersCount, 15200);
  assert.equal(u1.hasFollowBackIntent, true);

  const u2 = parsed.users[1];
  assert.equal(u2.badgeType, 'gold');
  assert.equal(u2.followState, 'following');
});

test('detects end-of-list 0| cursor and formats compact follower counts', () => {
  const endPayload = {
    data: {
      user: {
        result: {
          timeline: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [
                    {
                      entryId: 'cursor-bottom-0',
                      content: { cursorType: 'Bottom', value: '0|123456' },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  };
  const parsed = GraphQLParser.parseFollowersResponse(endPayload, { isVerifiedFollowersSource: true });
  assert.equal(parsed.bottomCursor, null);

  assert.equal(XBF.formatCompactNumber(842), '842');
  assert.equal(XBF.formatCompactNumber(1500), '1.5k');
  assert.equal(XBF.formatCompactNumber(12800), '1.3万');
});

test('batch follow speed presets enforce safe human-like pacing and manifest version parity', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, XBF.VERSION);
  assert.ok(XBF.BATCH_SPEED_PRESETS.balanced.minDelayMs >= 2500);
  assert.ok(XBF.BATCH_SPEED_PRESETS.balanced.maxDelayMs > XBF.BATCH_SPEED_PRESETS.balanced.minDelayMs);
  assert.ok(XBF.BATCH_SPEED_PRESETS.conservative.minDelayMs >= 4000);
});

console.log(`\nAll ${passed} tests passed!`);
