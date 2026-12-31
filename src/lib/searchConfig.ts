/** Relevance weights used by the faculty recommendation engine. Tune here without touching the algorithm. */
export const SEARCH_WEIGHTS = {
  interest: 10,
  project: 7,
  projectDescription: 2.5,
  publicationTitle: 3,
  publicationAbstract: 1,
  /** multiplier by how the evidence was matched to the query */
  match: { exact: 1, concept: 0.9, child: 0.7, fuzzy: 0.6, related: 0.35 },
  /** cap per evidence type so prolific authors don't drown out stated interests */
  caps: { interest: 25, project: 28, projectDescription: 8, publicationTitle: 30, publicationAbstract: 8 },
  recentPublicationBonus: 0.25,
  recentYears: 5,
  /** fuse.js threshold for resolving misspelt topics to taxonomy concepts */
  fuzzyThreshold: 0.32,
}
