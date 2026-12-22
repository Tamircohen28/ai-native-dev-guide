// Settings for the site. Everything here is public: it ships to every visitor.

export const REPO = "https://github.com/Tamircohen28/ai-native-dev-guide";
export const VIDEOS = `${REPO}/releases/download/videos-v1/`;

// The Supabase project behind likes, comments and the leaderboard. The key is the publishable
// one, made to be seen: what it may do is decided by site/backend/migrations. Leave the URL
// empty to run the site without the social features. The host is also named in the content
// security policy in index.html.
export const SUPABASE_URL = "https://qahsxbmtvjxxyaobghjk.supabase.co";
export const SUPABASE_KEY = "sb_publishable_tLlc5VIr-OqTSjn_7KCkjw_08MGmG7U";
