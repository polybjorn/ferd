# Changelog entries

One file per user-visible change: `<issue>.<category>.md`, for example `498.fixed.md`. The category is a Keep a Changelog one in lower case (`added`, `changed`, `deprecated`, `removed`, `fixed`, `security`) and the content is the entry text, with no leading `- `. For several entries in one file, start each with `- `. `scripts/changelog-release.py` folds the files into `CHANGELOG.md` at release and removes them.
