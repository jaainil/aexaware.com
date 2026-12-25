import rss from '@astrojs/rss';
import { getWordPressPosts } from '@/lib/wordpress';
import type { APIContext } from 'astro';

export const prerender = false;

export async function GET(context: APIContext) {
    const sortedPosts = await getWordPressPosts();

    return rss({
        title: 'Aexaware Infotech Blog',
        description: 'Insights on web development, AI/ML, cloud solutions, and digital innovation from Aexaware Infotech - your trusted software development partner in Vadodara, Gujarat, India.',
        site: context.site ?? new URL("https://aexaware.com"),
        customData: `<language>en-us</language>
        <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
        <sy:updatePeriod>weekly</sy:updatePeriod>
        <sy:updateFrequency>1</sy:updateFrequency>`,
        items: sortedPosts.map((post) => ({
            title: post.title,
            description: post.description,
            pubDate: post.date,
            link: `/blog/${post.id}/`,
            categories: ['Technology', 'Web Development', 'AI/ML'] as const,
            author: post.authorName,
        })),
    });
}
