import matter from 'gray-matter';

const disabledJsEngine = {
  parse: (): Record<string, unknown> => {
    throw new Error('JavaScript frontmatter engine is disabled');
  },
};

const SAFE_MATTER_OPTIONS = {
  engines: {
    js: disabledJsEngine,
    javascript: disabledJsEngine,
  },
};

export const parseFrontmatter = (input: string): matter.GrayMatterFile<string> => {
  return matter(input, SAFE_MATTER_OPTIONS);
};

export const stringifyFrontmatter = (content: string, data: Record<string, unknown>): string => {
  return matter.stringify(content, data);
};

/**
 * Remove any falsy or undefined values from nested object
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sanitize = (obj: any): any => {
  return JSON.parse(
    JSON.stringify(obj, (_key, value) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return value === null ? undefined : value;
    })
  );
};

export const mergeFrontmatter = (
  textWithFrontMatter: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  newFrontMatter: Record<string, any>
): string => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const cleanFrontmatter = sanitize(newFrontMatter);
  const { data, content } = parseFrontmatter(textWithFrontMatter);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const mergedFrontMatter = Object.assign({}, data, cleanFrontmatter);
  return stringifyFrontmatter(content, mergedFrontMatter as Record<string, unknown>);
};
