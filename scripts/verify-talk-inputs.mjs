// Compare the private inputs before editorial selection or sentiment labelling.
// Never log the posts, their authors or the model inputs.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolveTalkPosts } from './talk-posts.mjs';

export async function verifyTalkInputs(path, evidence, input) {
  const start = Date.parse(evidence.window.startInclusive);
  const stop = Date.parse(evidence.window.endExclusive);
  const talk = evidence.sources.find(s => s.source === 'nervos-talk');
  if (!talk || stop - start !== 86_400_000 || new Date(start).toISOString() !== input.end + 'T00:00:00.000Z') {
    throw new Error('Mismatched Nervos Talk reporting days.');
  }
  const stream = await resolveTalkPosts({ path, offline: true, start: start - 13 * 86_400_000, stop });
  const replies = stream.posts.filter(p => p.postNumber > 1);
  const today = replies.filter(p => Date.parse(p.publishedAt) >= start);
  const digest = talk.evidence.filter(p => p.kind === 'reply');
  const sentiment = input.items.filter(p => p.source === 'nervos-talk' && p.postNumber > 1);
  function matches(expected, actual) {
    const byId = new Map(actual.map(p => [p.id, p]));
    return actual.length === expected.length && expected.every(p => {
      const row = byId.get(p.id);
      return row && row.url === p.url && row.text === p.text && Date.parse(row.publishedAt) === Date.parse(p.publishedAt);
    });
  }
  if (talk.repliesInWindow !== today.length || !matches(today, digest) || !matches(replies, sentiment)
    || sentiment.some(p => p.day !== p.publishedAt.slice(0, 10))) {
    throw new Error('Talk replies differ between the frozen stream, daily evidence and sentiment inputs. Rebuild both inputs.');
  }
  return {
    day: input.end, replies: today.length, authorReplies: digest.filter(p => p.isTopicAuthor).length,
    repliesInBothWeeks: replies.length, complete: stream.complete && talk.replyCoverage === 'complete'
      && !input.gaps.includes('nervos-talk:partial-stream'),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [path, news, mood] = process.argv.slice(2);
  const read = async file => JSON.parse(await readFile(file, 'utf8'));
  try {
    const result = await verifyTalkInputs(path, await read(news), await read(mood));
    console.log(JSON.stringify(result));
    if (!result.complete) process.exitCode = 2;
  } catch {
    console.error('Talk inputs are missing, inconsistent or invalid. Verify the reporting day and use the same frozen file for both inputs.');
    process.exitCode = 1;
  }
}
