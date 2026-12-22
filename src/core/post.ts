export const postPattern = /^https:\/\/x\.com\/(\w{1,20})\/status\/\d{1,25}$/;

export const posterOf = (post: string) => postPattern.exec(post)?.[1] ?? null;
