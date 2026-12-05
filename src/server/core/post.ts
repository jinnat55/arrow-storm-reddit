import { reddit, redis } from '@devvit/web/server';

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

export const createPost = async () => {
  const date = todayUtc();
  const post = await reddit.submitCustomPost({
    title: `Arrow Storm ${date}: clear the terrace before the sky falls`,
  });
  try {
    const pin = await reddit.submitComment({
      id: post.id,
      text: `Post your result here, spoiler-free. Same storm for everyone today (${date}). 0 stones = 3 stars.`,
    });
    await pin.distinguish(true);
    await redis.set(`as:pin:${post.id}`, pin.id);
  } catch (error) {
    console.error(`Pinned comment failed: ${error}`);
  }
  return post;
};
