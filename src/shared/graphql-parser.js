(function (root) {
  'use strict';

  const XBF = root.XBF || (root.XBF = {});

  function extractUserFromGraphQLResult(userResult, options) {
    if (!userResult || typeof userResult !== 'object') return null;

    // Unwrap nested result if wrapped (e.g. { result: { __typename: 'User', ... } })
    const raw = userResult.result && typeof userResult.result === 'object'
      ? userResult.result
      : userResult;

    if (raw.__typename && raw.__typename !== 'User') {
      return null;
    }

    const legacy = raw.legacy || {};
    const core = raw.core || {};
    const avatarObj = raw.avatar || {};
    const rel = raw.relationship_perspectives || {};
    const verification = raw.verification || {};
    const privacy = raw.privacy || {};

    const handle = String(core.screen_name || legacy.screen_name || '').trim();
    if (!handle) return null;

    const handleLower = handle.toLowerCase();
    const userId = String(raw.rest_id || '').trim();
    const name = String(core.name || legacy.name || handle).trim();
    const bio = String(raw.profile_bio?.description || legacy.description || '').replace(/\s+/g, ' ').trim();
    const avatar = String(avatarObj.image_url || legacy.profile_image_url_https || '').trim();

    // Relationship state
    const isFollowing = Boolean(
      typeof rel.following === 'boolean' ? rel.following : legacy.following
    );
    const followRequestSent = Boolean(legacy.follow_request_sent);
    const isBlocking = Boolean(
      typeof rel.blocking === 'boolean' ? rel.blocking : legacy.blocking
    );
    const followsYou =
      typeof rel.followed_by === 'boolean'
        ? rel.followed_by
        : typeof legacy.followed_by === 'boolean'
          ? legacy.followed_by
          : true;

    let followState = 'not_following';
    if (isFollowing) {
      followState = 'following';
    } else if (followRequestSent) {
      followState = 'pending';
    } else if (isBlocking) {
      followState = 'blocked';
    }

    // Badge classification
    const verifiedType = String(verification.verified_type || legacy.verified_type || '').toLowerCase();
    const isBlueVerified = Boolean(raw.is_blue_verified);
    const isLegacyVerified = Boolean(verification.verified ?? legacy.verified);
    const isVerifiedFollowersSource = Boolean(options?.isVerifiedFollowersSource);

    let badgeType = 'none';
    let isVerified = false;
    if (verifiedType === 'business') {
      badgeType = 'gold';
      isVerified = true;
    } else if (verifiedType === 'government') {
      badgeType = 'gray';
      isVerified = true;
    } else if (isBlueVerified) {
      badgeType = 'blue';
      isVerified = true;
    } else if (isLegacyVerified || isVerifiedFollowersSource) {
      badgeType = 'verified_hidden';
      isVerified = true;
    }

    const followersCount = Number.isFinite(Number(legacy.followers_count))
      ? Number(legacy.followers_count)
      : null;
    const followingCount = Number.isFinite(Number(legacy.friends_count))
      ? Number(legacy.friends_count)
      : null;
    const isProtected = Boolean(
      typeof privacy.protected === 'boolean' ? privacy.protected : legacy.protected
    );

    return {
      handle,
      handleLower,
      userId,
      name: name || handle,
      bio,
      avatar,
      url: `https://x.com/${handle}`,
      followState,
      isVerified,
      badgeType,
      followsYou,
      followersCount,
      followingCount,
      isProtected,
      hasFollowBackIntent: XBF.hasFollowBackIntent ? XBF.hasFollowBackIntent(name, bio) : false,
    };
  }

  function parseFollowersResponse(json, options) {
    const timeline =
      json?.data?.user?.result?.timeline?.timeline ||
      json?.data?.user?.result?.timeline_v2?.timeline ||
      null;

    const instructions = Array.isArray(timeline?.instructions) ? timeline.instructions : [];
    const users = [];
    let bottomCursor = null;

    for (const inst of instructions) {
      let entries = [];
      if (inst?.type === 'TimelineAddEntries' && Array.isArray(inst.entries)) {
        entries = inst.entries;
      } else if (inst?.type === 'TimelineReplaceEntry' && inst.entry) {
        entries = [inst.entry];
      }

      for (const entry of entries) {
        const content = entry?.content;
        if (!content) continue;

        const isBottomCursor =
          content.cursorType === 'Bottom' ||
          (content.entryType === 'TimelineTimelineCursor' && content.cursorType === 'Bottom') ||
          String(entry.entryId || '').startsWith('cursor-bottom-');

        if (isBottomCursor && typeof content.value === 'string' && content.value) {
          bottomCursor = content.value;
          continue;
        }

        const userResult = content?.itemContent?.user_results?.result;
        if (userResult) {
          const parsed = extractUserFromGraphQLResult(userResult, options);
          if (parsed) {
            users.push(parsed);
          }
        }
      }
    }

    // X signals true end-of-list with cursor starting with "0|"
    const isEndOfList = !bottomCursor || bottomCursor.startsWith('0|') || users.length === 0;

    return {
      users,
      bottomCursor: isEndOfList ? null : bottomCursor,
      hasTimeline: Boolean(timeline),
    };
  }

  XBF.GraphQLParser = {
    extractUserFromGraphQLResult,
    parseFollowersResponse,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = XBF.GraphQLParser;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
