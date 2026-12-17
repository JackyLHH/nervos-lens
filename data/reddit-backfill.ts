import type { RedditTopic } from "../lib/reddit-collection";

export const redditBackfillCollectedAt = "2026-12-17T03:06:17.000Z";

type PostReference = [
  id: string,
  title: string,
  publishedAt: string,
  score: number,
  replies: number,
];

// The initial public Reddit listing, checked down to November 30 UTC.
const communityPosts: PostReference[] = [
  ["1ym8t70", "Builders Story", "2026-12-16T12:48:27.872Z", 11, 1],
  ["1ylguzk", "What is Homomorphic Encryption?", "2026-12-15T13:55:07.879Z", 6, 0],
  ["1ylggks", "What is a Replay Attack in Blockchain?", "2026-12-15T13:36:01.314Z", 8, 0],
  ["1yj4vgm", "All roads eventually lead to Nervos", "2026-12-12T14:20:00.739Z", 35, 2],
  ["1yiaqgj", "Fiber DevLog 43", "2026-12-11T12:50:25.725Z", 10, 0],
  ["1yhizcn", "CKB Monthly DevLog", "2026-12-10T13:41:04.951Z", 24, 2],
  ["1yh3pcm", "Why Crypto-Agility Matters in 90 Seconds (ELI5 Video)", "2026-12-09T23:11:20.327Z", 6, 0],
  ["1yfuzme", "Why nervos $ckb is a head of its time?", "2026-12-08T11:19:49.359Z", 40, 0],
  ["1yfoxsu", "$ckb tech was always ahead of its time. Lots of people are paying attention now that quantum computers and bitcoin is in the headlines.", "2026-12-08T05:10:26.362Z", 31, 1],
  ["1yf3uo2", "CKBA Presents: Question Time — Inside CKBA’s Research Team", "2026-12-07T13:59:46.989Z", 25, 0],
  ["1ydly3i", "Purchasing/Swapping for $CKB", "2026-12-05T16:34:02.552Z", 14, 6],
  ["1ydlvqi", "WELCOME NEW ERA", "2026-12-05T16:31:13.617Z", 32, 6],
  ["1ydl5ak", "Recovering funds from portal wallet", "2026-12-05T16:00:04.084Z", 6, 6],
  ["1ydi09m", "CKB and QR", "2026-12-05T13:39:17.071Z", 23, 0],
  ["1yctwde", "Can anyone share the sour code and details for custom token on MM", "2026-12-04T17:23:37.680Z", 3, 0],
  ["1ybz8hg", "CKB already has post-quantum signatures on mainnet - ETH and BTC doe not.", "2026-12-03T17:02:15.940Z", 38, 8],
  ["1ybtjap", "Cryptography Breaks.Can Your Chain Adapt?", "2026-12-03T13:02:01.233Z", 14, 0],
  ["1ybr1ju", "Is it CKB's time to shine?", "2026-12-03T10:44:37.601Z", 35, 16],
  ["1ybozub", "Does the ckb team not have anything to say on the recent RSA/NIST announcement", "2026-12-03T08:36:10.350Z", 1, 0],
  ["1yay5k2", "CKBA Presents: Question time with TEX Labs and CKBolt", "2026-12-02T13:09:19.860Z", 10, 1],
  ["1ya05qr", "Changing the Locks: Crypto's Troubled Migration to a Post-Quantum World", "2026-12-01T10:40:46.084Z", 12, 0],
  ["1y9zlpl", "Blockchain Crypto Agility: CKB’s Key to Quantum Safety", "2026-12-01T10:07:25.673Z", 22, 1],
  ["1y9ziwj", "What Is Ed25519?", "2026-12-01T10:02:35.967Z", 5, 0],
];

// Reddit-wide search results, checked against the original threads.
const sitewidePosts: [subreddit: string, post: PostReference][] = [
  ["CryptoJobsList", ["1ylaygy", "[HIRING] Payment Channel Team Lead at CKBA", "2026-12-15T07:58:56.564Z", 1, 0]],
  ["CriptoTendencia", ["1ygm7na", "Quantum-Resistant Crypto: Which Projects Are Actually Preparing for the Future?", "2026-12-09T09:40:30.720Z", 12, 7]],
  ["TREZOR", ["1yeyqdc", "Plans to add support for CKB (Nervos Network)?", "2026-12-07T09:12:31.925Z", 3, 2]],
  ["MultiAssetHub", ["1yddc3o", "Quantum Computing and Crypto: Should We Be Paying More Attention?", "2026-12-05T08:59:17.910Z", 7, 2]],
  ["CryptoExchange", ["1yd73ow", "Is quantum computing actually going to break crypto, or are we just buying into fud (and missing the next big narrative) ?", "2026-12-05T03:05:57.604Z", 4, 10]],
];

function toTopic(subreddit: string, [id, title, publishedAt, score, replyCount]: PostReference): RedditTopic {
  return {
    id: `reddit:${id}`,
    title,
    source: "reddit",
    subreddit,
    url: `https://www.reddit.com/r/${subreddit}/comments/${id}/`,
    publishedAt,
    publishedAtPrecision: "time",
    publishedAtEstimated: false,
    updatedAt: publishedAt,
    score,
    replyCount,
  };
}

export const redditBackfillTopics = [
  ...communityPosts.map((post) => toTopic("NervosNetwork", post)),
  ...sitewidePosts.map(([subreddit, post]) => toTopic(subreddit, post)),
].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
