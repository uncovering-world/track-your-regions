/**
 * The source that fills Squares & streets, and the kind it fills (migration
 * 151): a module of its own, so a reader of the id alone (the OpenStreetMap
 * layer's build, which keeps the squares' areas whole and reads their
 * outlines, ADR-0232 decision 2) does not load the kind's classifier and its
 * readers.
 */
export const SQUARES_SOURCE_ID = 9;
