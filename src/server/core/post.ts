import { reddit } from '@devvit/web/server';

/** Creates a post that opens the app's default entrypoint (the inline splash view). */
export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'Gearfolk',
  });
};
