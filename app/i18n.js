// UI strings, one table per language. A view asks for text by key, and a key
// a language's table lacks falls back to English, so a table can be partial.
// Keys are grouped by view; `common` is for words that more than one view
// shares. English is the full set the tests hold the views to.

import { REGISTRY } from './languages.js';

const STRINGS = {
  'category.none': 'Uncategorized',
  'region.none': 'No region',
  'err.readOnly': 'This map is read-only.',
  'err.auth.invalid_credentials': 'Wrong username or password.',
  'err.auth.current_password_wrong': 'The current password is wrong.',
  'err.auth.too_many_attempts': 'Too many failed sign-in attempts. Try again later.',
  'err.auth.registration_closed': 'Registration is closed.',
  'err.auth.username_taken': 'That username is taken.',
  'err.import.invalid_zip': 'This file is not a valid zip.',
  'err.import.too_large': 'The zip is too large to import.',
  'err.body_too_large': 'The file is too large.',
  'area.err.notGeojson': 'This file is not valid GeoJSON.',
  'area.err.crs': 'The file is in {crs}. Reproject it to WGS84.',
  'area.err.noPolygons': 'The file has no polygons.',
  'area.err.coordinate': 'The file has a malformed coordinate.',
  'area.err.polygon': 'The file has a malformed polygon.',
  'area.err.projected': 'Coordinates are outside the lon/lat range, so the file is probably in a projected system such as UTM33 (EPSG:25833). Reproject it to WGS84.',
  'backup.err.notZip': 'This is not a zip file.',
  'backup.err.compression': 'The zip uses an unsupported compression.',
  'backup.err.noData': 'This zip has no Ferd data.',
  'backup.err.damaged': 'The zip is damaged.',
  'common.close': 'Close',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.loading': 'Loading…',
  'common.add': 'Add',
  'common.delete': 'Delete',
  'common.confirm': 'Confirm',
  'common.save': 'Save',
  'common.remove': 'Remove',
  'common.manage': 'Manage',
  'common.edited': 'Edited',
  'common.unused': 'Unused',
  'common.unnamed': '(unnamed)',
  'common.filter': 'Filter…',
  'common.showNotes': 'Show notes',
  'common.hideNotes': 'Hide notes',
  'common.hiddenByDefault': 'Hidden by default on the map',
  'common.shownByDefault': 'Show on the map by default',

  'syncIssues.title': 'Changes waiting to sync',
  'syncIssues.bannerStuck.one': "{count} change can't sync.",
  'syncIssues.bannerStuck.other': "{count} changes can't sync.",
  'syncIssues.bannerKept.one': '{count} refused upload is kept on this device.',
  'syncIssues.bannerKept.other': '{count} refused uploads are kept on this device.',
  'syncIssues.stuckLead': 'The server keeps failing these. Other changes sync past them, except those to the same routes, which wait.',
  'syncIssues.keptLead': 'The server refused these uploads. Their GPX is kept on this device so you can save it.',
  'syncIssues.none': 'Nothing is waiting.',
  'syncIssues.retry': 'Retry',
  'syncIssues.discard': 'Discard',
  'syncIssues.save': 'Save GPX',
  'syncIssues.dismiss': 'Dismiss',
  'syncIssues.retryFailed': 'Could not sync: {message}',
  'syncIssues.saveFailed': 'Could not save the GPX file: {message}',
  'syncIssues.discardFailed': 'Could not discard the change: {message}',
  'syncIssues.dismissFailed': 'Could not dismiss the upload: {message}',
  'syncIssues.noText': 'This device has no copy of the file.',
  'syncIssues.op.upload': 'Upload {name}',
  'syncIssues.op.delete': 'Delete {name}',
  'syncIssues.op.move': 'Move or rename {name}',
  'syncIssues.op.completed': 'Mark {name} walked or planned',
  'syncIssues.op.region': 'Change region {name}',
  'syncIssues.op.change': 'Change {name}',

  'time.seconds': '{n}s ago',
  'time.minutes': '{n}m ago',
  'time.hours': '{n}h ago',
  'time.days': '{n}d ago',
  'unit.km': '{n} km',
  'unit.m': '{n} m',
  'unit.mi': '{n} mi',
  'unit.ft': '{n} ft',
  'device.unknown': 'Unknown device',

  'settings.tab.general': 'General',
  'settings.tab.appearance': 'Appearance',
  'settings.tab.backup': 'Backup',
  'settings.tab.account': 'Account',
  'settings.tab.security': 'Security',
  'settings.tab.map': 'Map',
  'settings.tab.lists': 'Lists',
  'settings.tab.server': 'Server',
  'settings.tab.users': 'Users',
  'settings.about.general': 'Features, fields, language, units',
  'settings.about.appearance': 'Theme, markers, route lines',
  'settings.about.map': 'Layers, what is shown, buttons',
  'settings.about.lists': 'Categories, regions, countries',
  'settings.about.account': 'Public sharing, password',
  'settings.about.security': 'Sessions, API tokens',
  'settings.about.backup': 'Export and import',
  'settings.about.server': 'Access, catalog',
  'settings.about.app': 'Version, licenses, map credits',
  'settings.about.updates': 'The catalog has newer details',
  'settings.about.users': 'Accounts on this server',

  'settings.general.visibleFeatures': 'Show in Ferd',
  'settings.general.places': 'Places',
  'settings.general.routes': 'Routes',
  'settings.general.history': 'History',
  'settings.general.catalog': 'Catalog',
  'settings.general.logs': 'Logs',
  'settings.general.countries': 'Visited countries',
  'settings.general.markedCountries': 'Marked countries',
  'settings.general.markedCountriesHint': 'Visited, but with no place in them',
  'settings.general.markedCountriesOff': 'To see them on the map, turn on Visited countries under General.',
  'settings.general.markedCountriesEmpty': 'No countries marked yet.',
  'settings.general.optionalFields': 'Optional fields',
  'settings.general.fieldDate': 'Date',
  'settings.general.fieldImage': 'Image',
  'settings.general.fieldLocalName': 'Local name',
  'settings.general.fieldNote': 'Note',
  'settings.general.fieldRating': 'Rating',
  'settings.general.fieldTags': 'Tags',
  'settings.general.units': 'Units',
  'settings.general.imperial': 'Imperial (mi, ft)',
  'settings.general.metric': 'Metric (km, m)',
  'settings.general.language': 'Language',
  'settings.general.categories': 'Categories',
  'settings.general.categoriesHint': 'Group your places',
  'settings.general.regions': 'Regions',
  'settings.general.regionsHint': 'Group your routes',
  'settings.general.languageUnits': 'Language and units',
  'settings.general.yourLists': 'Your lists',

  'settings.appearance.theme': 'Theme',
  'settings.appearance.mode': 'Mode',
  'settings.appearance.modeDark': 'Dark',
  'settings.appearance.modeLight': 'Light',
  'settings.appearance.modeSystem': 'System',
  'settings.appearance.markers': 'Markers and routes',
  'settings.appearance.pinStyle': 'Pin style',
  'settings.appearance.pinDot': 'Dot',
  'settings.appearance.pinFlag': 'Flag',
  'settings.appearance.pinPin': 'Pin',
  'settings.appearance.pinRing': 'Ring',
  'settings.appearance.markerSize': 'Marker size',
  'settings.appearance.small': 'Small',
  'settings.appearance.default': 'Default',
  'settings.appearance.large': 'Large',
  'settings.appearance.routeWeight': 'Route line',
  'settings.appearance.thin': 'Thin',
  'settings.appearance.thick': 'Thick',
  'settings.appearance.placeCards': 'Place cards',
  'settings.appearance.cardsBottom': 'At the bottom',
  'settings.appearance.cardsPin': 'At the pin',
  'settings.appearance.routePictures': 'Route pictures',
  'settings.appearance.picturesColor': 'Color map',
  'settings.appearance.picturesMuted': 'Muted map',
  'settings.appearance.picturesLine': 'Line only',
  'settings.appearance.cluster': 'Cluster places',
  'settings.appearance.defaultVisibility': 'Shown when the map opens',
  'settings.appearance.visited': 'Visited places',
  'settings.appearance.want': 'Planned places',
  'settings.appearance.completed': 'Completed routes',
  'settings.appearance.planned': 'Planned routes',
  'settings.appearance.map': 'Map',
  'settings.appearance.tileLayer': 'Default layer',
  'settings.appearance.tileStyle': 'Tile style',
  'settings.appearance.tileNone': 'None',
  'settings.appearance.tileContrast': 'Contrast',
  'settings.appearance.tileGrayscale': 'Grayscale',
  'settings.appearance.tileMuted': 'Muted',
  'settings.appearance.tileSepia': 'Sepia',
  'settings.appearance.rememberView': 'Remember last view',
  'settings.appearance.controls': 'Buttons on the map',
  'settings.appearance.tilePicker': 'Tile layer picker',
  'settings.appearance.filterPanel': 'Filter panel',
  'settings.appearance.zoomButtons': 'Zoom buttons',
  'settings.appearance.expandButton': 'Expand button',

  'transfer.merge': 'Merge',
  'transfer.replaceAll': 'Replace all',
  'transfer.prefsOnly': 'Settings only',
  'transfer.chooseFile': 'Choose zip file',
  'transfer.noFile': 'No file selected',
  'transfer.import': 'Import',
  'transfer.importing': 'Importing…',
  'transfer.fromExport': 'From a Ferd export',
  'transfer.everything': 'Everything',
  'transfer.everythingHint': 'Places, routes, settings',
  'transfer.mapData': 'Map data only',
  'transfer.mapDataHint': 'For tools like QGIS',
  'transfer.downloadZip': 'Download zip',
  'transfer.downloadGeojson': 'Download GeoJSON',
  'transfer.replaceTitle': 'Replace all?',
  'transfer.replace': 'Replace',

  'backup.export': 'Export',
  'backup.exporting': 'Exporting…',
  'backup.exportFailed': 'Export failed: {message}',
  'backup.import': 'Import',
  'backup.importFailed': 'Import failed: {message}',
  'backup.imported': 'Imported {list}. Reloading…',
  'backup.replaceBody': 'This replaces your current on-device map (places and routes) with the contents of the zip.',
  'backup.exportRead': 'Could not read export',

  'account.publicSharing': 'Public sharing',
  'account.makePublic': 'Make my map public',
  'account.publicLink': 'Public link',
  'account.publicLinkHint': 'Anyone with the link can look, not change',
  'account.publishFailed': 'Could not make your map public: {message}',
  'account.unpublishFailed': 'Could not make your map private: {message}',
  'account.export': 'Export',
  'account.import': 'Import',
  'account.replaceBody': 'This replaces all of your current places, routes, and preferences with the contents of the zip. It cannot be undone.',
  'account.importedPlaces.one': '{count} place',
  'account.importedPlaces.other': '{count} places',
  'account.importedAreas.one': '{count} area',
  'account.importedAreas.other': '{count} areas',
  'account.importedRoutes.one': '{count} route',
  'account.importedRoutes.other': '{count} routes',
  'account.imported': 'Imported {list}.',
  'account.nothingImported': 'Nothing was imported.',
  'account.password': 'Password',
  'account.currentPassword': 'Current password',
  'account.newPassword': 'New password, at least 12 characters',
  'account.changePassword': 'Change password',
  'account.passwordChanged': 'Password changed. Other sessions on this account have been signed out.',

  'security.sessions': 'Active sessions',
  'security.signOutOthers': 'Sign out others',
  'security.signOutOthersTitle': 'Sign out other sessions?',
  'security.signOutOthersBody': 'This signs out every other browser and device signed in to this account. Your current session stays active, and any API tokens are unaffected.',
  'security.signOutOthersFailed': 'Could not sign out the other sessions: {message}',
  'security.signOutFailed': 'Could not sign out {device}: {message}',
  'security.couldNotLoadSessions': 'Could not load sessions.',
  'security.noSessions': 'No sessions.',
  'security.thisDevice': 'This device',
  'security.revoke': 'Revoke',
  'security.apiTokens': 'API tokens',
  'security.tokenName': 'Name',
  'security.tokenNamePlaceholder': 'Backup script',
  'security.scope': 'Access',
  'security.scopeFull': 'Full access',
  'security.scopeReadonly': 'Read-only',
  'security.expires': 'Expires',
  'security.days30': 'In 30 days',
  'security.days90': 'In 90 days',
  'security.year1': 'In 1 year',
  'security.never': 'Never',
  'security.createToken': 'Create token',
  'security.tokenCreated': "Token created. Copy it now, you won't see it again.",
  'security.couldNotLoadTokens': 'Could not load tokens.',
  'security.noTokens': 'No tokens.',
  'security.revokeTokenTitle': 'Revoke token',
  'security.revokeTokenBody': 'Any client using this token stops working immediately.',
  'security.revokeTokenFailed': 'Could not revoke the token "{name}": {message}',
  'security.used': 'used {ago}',
  'security.neverUsed': 'never used',
  'security.expiresOn': 'expires {date}',
  'security.noExpiry': 'no expiry',
  'security.active': 'active {ago}',
  'security.newToken': 'New token',

  'admin.instance': 'This server',
  'admin.statUsers': 'Users',
  'admin.statPublished': 'Published',
  'admin.statPlaces': 'Places',
  'admin.statRoutes': 'Routes',
  'admin.statFiles': 'Files',
  'admin.statDatabase': 'Database',
  'admin.couldNotLoadStats': 'Could not load stats.',
  'admin.access': 'Access',
  'admin.allowRegistration': 'Allow new users to register',
  'admin.allowPublishing': 'Allow users to publish public maps',
  'admin.disablePublishingTitle': 'Disable publishing',
  'admin.disablePublishingBody': 'Any currently public maps will be set back to private, and users will not be able to publish new ones. Continue?',
  'admin.openRegistrationFailed': 'Could not open registration: {message}',
  'admin.closeRegistrationFailed': 'Could not close registration: {message}',
  'admin.enablePublishingFailed': 'Could not enable publishing: {message}',
  'admin.disablePublishingFailed': 'Could not disable publishing: {message}',
  'admin.catalog': 'Catalog',
  'admin.includeShipped': 'Include shipped catalog',
  'admin.catalogHint': 'Places users can import',
  'admin.includeShippedFailed': 'Could not include the shipped catalog: {message}',
  'admin.excludeShippedFailed': 'Could not leave out the shipped catalog: {message}',
  'admin.couldNotLoadCatalog': 'Could not load catalog.',
  'admin.users': 'Users',
  'admin.couldNotLoadUsers': 'Could not load users.',
  'admin.ownEntries': 'Your own entries',
  'admin.roleAdmin': 'Admin',
  'admin.publicMap': 'Public map',
  'admin.actions': 'Actions for {name}',
  'admin.sessions.one': '{count} session',
  'admin.sessions.other': '{count} sessions',
  'admin.places.one': '{count} place',
  'admin.places.other': '{count} places',
  'admin.routes.one': '{count} route',
  'admin.routes.other': '{count} routes',
  'admin.unpublish': 'Unpublish',
  'admin.revoke': 'Sign out everywhere',
  'admin.promote': 'Promote',
  'admin.demote': 'Demote',
  'admin.delete': 'Delete',
  'admin.unpublishTitle': 'Force unpublish {name}',
  'admin.unpublishBody': "{name}'s map will no longer be reachable at the public URL. They can republish if global publishing is on.",
  'admin.unpublishFailed': 'Could not unpublish {name}: {message}',
  'admin.revokeTitle': 'Sign out {name} everywhere',
  'admin.revokeBody': 'Signs {name} out on every device they are currently signed in on.',
  'admin.revokeFailed': 'Could not sign out {name}: {message}',
  'admin.promoteTitle': 'Promote {name}',
  'admin.promoteBody': '{name} will get full admin access, including Server and Users in Settings and the ability to delete other users.',
  'admin.promoteFailed': 'Could not promote {name}: {message}',
  'admin.demoteTitle': 'Demote {name}',
  'admin.demoteBody': '{name} will lose admin access on their next request.',
  'admin.demoteFailed': 'Could not demote {name}: {message}',
  'admin.deleteTitle': 'Delete user {name}',
  'admin.deleteBody': 'Permanently removes {name}, all their sessions, and their data folder (places, routes, preferences). This cannot be undone.',
  'admin.deleteConfirm': 'Delete user',
  'admin.deleteFailed': 'Could not delete the user {name}: {message}',
  'admin.cleanupWarning': 'User deleted, but data folder cleanup incomplete: {warning}',

  'catalog.manageTitle': 'Manage catalog',
  'catalog.empty': 'Catalog is empty.',
  'catalog.couldNotLoad': 'Could not load catalog.',
  'catalog.unhideTitle': 'Unhide for users',
  'catalog.hideTitle': 'Hide from users',
  'catalog.unhide': 'Unhide',
  'catalog.hide': 'Hide',
  'catalog.unhideFailed': 'Could not unhide "{name}": {message}',
  'catalog.hideFailed': 'Could not hide "{name}": {message}',
  'catalog.removeTitle': 'Remove from catalog',
  'catalog.removeBody': 'Remove "{name}" from the site catalog? Users who already imported it keep their copy.',
  'catalog.removeFailed': 'Could not remove "{name}" from the catalog: {message}',
  'catalog.removeAll': 'Remove all',
  'catalog.removeAllTitle': 'Remove all local catalog entries',
  'catalog.removeAllBody': 'Empties only the local catalog additions. Shipped entries remain (toggle them off above to hide). Users who already imported keep their copies.',
  'catalog.removeAllFailed': 'Could not remove the local catalog entries: {message}',
  'catalog.pickerTitle': 'Add to catalog',
  'catalog.noPlaces': 'You have no places to promote yet. Add some first.',
  'catalog.allIn': 'All your places are already in the catalog.',
  'catalog.pickerLoadFailed': 'Could not load catalog: {message}',
  'catalog.selectAll': 'Select all',
  'catalog.deselectAll': 'Deselect all',
  'catalog.addSelected': 'Add selected',
  'catalog.addCount': 'Add {n} selected',
  'catalog.addTitle': 'Add to catalog?',
  'catalog.addBody.one': 'Add {count} place to the shared catalog? They become available for everyone to browse and import.',
  'catalog.addBody.other': 'Add {count} places to the shared catalog? They become available for everyone to browse and import.',
  'catalog.addConfirm': 'Add {n}',
  'catalog.adding': 'Adding…',
  'catalog.skipped': 'Added {added}, skipped {skipped} (already in catalog).',

  'categories.title': 'Manage categories',
  'categories.add': 'Add',
  'categories.newPlaceholder': 'New category',
  'categories.slugPreview': 'Will be saved as slug {slug}.',
  'categories.clearWarning.one': '{count} item will lose its category',
  'categories.clearWarning.other': '{count} items will lose their category',
  'categories.resetColors': 'Reset colors',
  'categories.empty': 'No categories yet.',
  'categories.drag': 'Drag to reorder',
  'categories.colorLabel': 'Color',
  'categories.color': 'Color {n}',
  'categories.slugTitle': 'slug: {slug}',
  'categories.inUse.one': 'Used by {count} place or area',
  'categories.inUse.other': 'Used by {count} places and areas',
  'categories.remove': 'Remove category',
  'categories.labelRequired': 'Display label required',
  'categories.noSlug': 'Display label has no usable letters or digits for a slug',
  'categories.slugExists': 'A category with slug "{slug}" already exists',
  'categories.confirmTitle.one': 'Remove category in use?',
  'categories.confirmTitle.other': 'Remove categories in use?',
  'categories.confirmBody.one': '{count} item will lose its category ({slugs}) when you save. This cannot be undone.',
  'categories.confirmBody.other': '{count} items will lose their category ({slugs}) when you save. This cannot be undone.',

  'regions.title': 'Manage regions',
  'regions.clearWarning.one': '{count} route will lose its region',
  'regions.clearWarning.other': '{count} routes will lose their region',
  'regions.empty': 'No regions yet. Upload a route with a region to create one.',
  'regions.remove': 'Remove region',
  'regions.duplicate': 'Two regions have the same name.',
  'regions.nameRequired': 'Region name cannot be empty.',

  'logs.auditTitle': 'Audit log',
  'logs.activityTitle': 'Activity log',
  'logs.none': 'No events recorded yet.',
  'logs.couldNotLoad': 'Could not load logs.',
  'logs.loadOlder': 'Load older',
  'logs.clearAll': 'Clear all',
  'logs.clearAudit': 'Clear audit log',
  'logs.clearActivity': 'Clear activity log',
  'logs.clearBody': 'This permanently deletes all logged events. Continue?',
  'logs.clearAuditFailed': 'Could not clear the audit log: {message}',
  'logs.clearActivityFailed': 'Could not clear the activity log: {message}',
  'logs.anon': 'anon',
  'logs.unknown': 'unknown',
  'logs.unknownUser': 'unknown user',
  'logs.wrongPassword': 'wrong password',
  'logs.mode': '{mode} mode',
  'logs.signedIn': '{actor} signed in',
  'logs.failedSignIn': 'Failed sign-in for {target}',
  'logs.registered': '{actor} registered',
  'logs.registeredFirst': '{actor} registered (first user)',
  'logs.madePublic': '{actor} made map public',
  'logs.madePrivate': '{actor} made map private',
  'logs.imported': '{actor} imported {list}',
  'logs.promoted': '{actor} promoted {target}',
  'logs.demoted': '{actor} demoted {target}',
  'logs.forceUnpublished': '{actor} force-unpublished {target}',
  'logs.revokedSessions.one': '{actor} revoked {count} session for {target}',
  'logs.revokedSessions.other': '{actor} revoked {count} sessions for {target}',
  'logs.userDeleted': '{actor} deleted {target}',
  'logs.unpublishedAll': '{actor} force-unpublished all users',
  'logs.usersAffected.one': '{count} user affected',
  'logs.usersAffected.other': '{count} users affected',
  'logs.publishingOpened': '{actor} opened publishing',
  'logs.publishingClosed': '{actor} closed publishing',
  'logs.registrationOpened': '{actor} opened registration',
  'logs.registrationClosed': '{actor} closed registration',
  'logs.logsCleared': '{actor} cleared the audit log',
  'logs.placeCreated': 'Added place {target}',
  'logs.placeUpdated': 'Edited place {target}',
  'logs.placeDeleted': 'Deleted place {target}',
  'logs.categoryCleared': 'Cleared category {target}',
  'logs.areaCreated': 'Added area {target}',
  'logs.areaUpdated': 'Edited area {target}',
  'logs.areaDeleted': 'Deleted area {target}',
  'logs.routeCreated': 'Added route {target}',
  'logs.routeUpdated': 'Edited route {target}',
  'logs.routeDeleted': 'Deleted route {target}',
  'logs.routeCompleted': 'Marked {target} completed',
  'logs.routePlanned': 'Marked {target} planned',
  'logs.routeMoved': 'Moved route {target}',
  'logs.inRegion': 'in {region}',
  'logs.fromRegion': 'from {region}',
  'logs.regionRenamed': 'Renamed region {from} to {target}',
  'logs.regionRenamedTo': 'Renamed region {target}',
  'logs.regionCleared': 'Cleared region {target}',
  'logs.localImported': 'Imported {places} places, {gpx} routes',
  'logs.otherBy': '{action} by {actor}',

  'form.name': 'Name',
  'form.localName': 'Local name',
  'form.localNamePlaceholder': 'In the local language',
  'form.latitude': 'Latitude',
  'form.longitude': 'Longitude',
  'form.location': 'Location',
  'form.pickOnMap': 'Pick on map',
  'form.category': 'Category',
  'form.newCategory': 'New category name',
  'form.country': 'Country',
  'form.tags': 'Tags',
  'form.note': 'Note',
  'form.imageUrl': 'Image link',
  'form.imagePlaceholder': 'https://example.com/photo.jpg',
  'form.sources': 'Sources',
  'form.sourcesPlaceholder': 'One link per line',
  'form.sourceUrl': 'Source link',
  'form.region': 'Region',
  'form.newRegion': 'New region name',
  'form.difficulty': 'Difficulty',
  'form.diffNone': 'None',
  'form.diffEasy': 'Easy',
  'form.diffModerate': 'Moderate',
  'form.diffHard': 'Hard',
  'form.diffExpert': 'Expert',
  'form.rating': 'Rating',
  'form.clear': 'Clear',
  'form.addNew': '+ Add new',
  'form.chooseFile': 'Choose file',
  'form.changeFile': 'Change',
  'form.noFile': 'No file selected',

  'place.editTitle': 'Edit place',
  'place.add': 'Add place',
  'place.coordsPlaceholder': '60.39299, 5.32415',
  'place.visited': 'I\u2019ve visited this place',
  'place.dateVisited': 'Date visited',
  'place.tagsPlaceholder': 'UNESCO, free-entry',
  'place.pickLocation': 'Enter coordinates or pick a location on the map.',

  'area.editTitle': 'Edit area',
  'area.deleteTitle': 'Delete area?',
  'area.deleteBody': 'Delete "{name}"?',
  'area.visited': 'I\u2019ve visited this area',
  'area.visitedHint': 'A visited place or completed route inside also makes it visited.',
  'area.findBoundary': 'Find a boundary',
  'area.aboutSearch': 'About this search',
  'area.searchNote': 'Nominatim, OpenStreetMap\u2019s search service, sees what you type and your IP address.',
  'area.searchPlaceholder': 'Search OpenStreetMap',
  'area.search': 'Search',
  'area.showAll': 'Show all {count} results',
  'area.credit': '\u00a9 OpenStreetMap contributors',
  'area.useFile': 'Use a GeoJSON file instead',
  'area.split': 'Keep as separate areas',
  'area.add': 'Add area',
  'area.countryOffer': '{name} is a country. Marked as visited, it fills like your other visited countries: land only, with no outline.',
  'area.countryMarked': '{name} is already marked as visited.',
  'area.markCountry': 'Mark as visited',
  'area.fallbackName': 'Area {n}',
  'area.polygons.one': '{n} polygon',
  'area.polygons.other': '{n} polygons',
  'area.points.one': '{n} point',
  'area.points.other': '{n} points',
  'area.parsed': '{polygons}, {points}.',
  'area.simplified': 'Simplified on save.',
  'area.ignored.one': 'Ignored {n} without a polygon.',
  'area.ignored.other': 'Ignored {n} without a polygon.',
  'area.noBoundary': 'No boundary found. Try the full name, or add the region or country.',
  'area.searchFailed': 'The search failed. Check your connection, or use a file.',
  'area.fileTooBig': 'The file is over 25 MB.',
  'area.needBoundary': 'Search for a boundary or choose a file.',

  'route.editTitle': 'Edit route',
  'route.add': 'Add route',
  'route.noRegion': '(No region)',
  'route.addRegion': '(Add new region\u2026)',
  'route.completed': 'I\u2019ve completed this route',
  'route.dateCompleted': 'Date completed',
  'route.tagsPlaceholder': 'summit, panorama, via-ferrata',
  'route.sourcePlaceholder': 'https://example.com/route',
  'route.nameRequired': 'Name is required',
  'route.regionRequired': 'Enter a new region name',
  'route.namePlaceholder': 'e.g. Summit Loop',
  'route.gpxFile': 'GPX file',
  'route.stripPii': 'Remove personal data from the GPX file',
  'route.stripPiiHint': 'Removes timestamps, author, and creator from the GPX file',
  'route.needFile': 'Pick a GPX file first.',

  'add.tabPlace': 'Place',
  'add.tabRoute': 'Route',
  'add.tabArea': 'Area',
  'add.titlePlace': 'Add place',
  'add.titleRoute': 'Add route',
  'add.titleArea': 'Add area',
  'add.titleBrowse': 'Add from catalog',
  'add.toCatalog': 'Catalog',
  'add.toForm': 'Back to the form',
  'add.titleBrowseRoutes': 'Add route from catalog',
  'browseRoutes.empty': 'No routes in the catalog yet.',
  'browseRoutes.hint': 'Adding one fetches the route from OpenStreetMap through this server, so it needs a connection.',
  'browseRoutes.noImport': 'Importing a route needs a Ferd server that can reach OpenStreetMap.',
  'browseCatalog.imported': 'Imported',
  'add.titleBrowseAreas': 'Add area from catalog',
  'browseAreas.empty': 'No areas in the catalog yet.',
  'browseAreas.hint': 'Adding one fetches the boundary from OpenStreetMap through this server, so it needs a connection.',
  'browseAreas.noImport': 'Importing an area needs a Ferd server that can reach OpenStreetMap.',

  'browse.loading': 'Loading catalog\u2026',
  'browse.allImported': "You've imported everything in the catalog.",
  'browse.empty': 'No catalog entries available yet. An admin can add some from Settings \u203a Server \u203a Catalog.',
  'browse.filters': 'Filters',
  'browse.tag': 'Tag',
  'browse.clearFilters': 'Clear filters',
  'browse.source': 'Source',
  'browse.showMore': 'Show more',
  'browse.selectAll': 'Select all',
  'browse.clearSelection': 'Clear selection',
  'browse.addSelected': 'Add selected',
  'browse.addCount': 'Add {count} selected',
  'browse.adding': 'Adding {n} of {total}\u2026',
  'browse.confirmTitle': 'Add {count} from the catalog?',
  'browse.someFailed': '{failed} of {total} failed: {errors}',

  'lists.places': 'Places',
  'lists.routes': 'Routes',
  'lists.areas': 'Areas',
  'lists.tabs': 'Lists',
  'lists.filters': 'Filters',
  'lists.clearFilters': 'Clear filters',
  'lists.view': 'View',
  'lists.viewGrid': 'List',
  'lists.viewCompact': 'Compact',
  'lists.viewGallery': 'Gallery',
  'lists.tags': 'Tags',
  'lists.noMatches': 'No matches',
  'lists.hiddenOnMap': '{count} hidden on the map',
  'lists.showAll': 'Show all',
  'lists.status': 'Status',
  'lists.category': 'Category',
  'lists.country': 'Country',
  'lists.region': 'Region',
  'lists.difficulty': 'Difficulty',
  'lists.rating': 'Rating',
  'lists.unrated': 'Unrated',
  'lists.stars.one': '{count} star',
  'lists.stars.other': '{count} stars',
  'lists.visited': 'Visited',
  'lists.want': 'Want to visit',
  'lists.groupByLetter': 'Group by first letter',
  'lists.openOnMap': 'Open on map',
  'lists.openSource': 'Open source',
  'lists.openDetail': 'Open detail',
  'lists.edit': 'Edit',
  'lists.applyCatalogUpdate': 'Apply catalog update',

  'popup.source': 'Go to source',
  'popup.edit': 'Edit',
  'popup.credit': 'Picture credit',
  'popup.more': 'More',
  'popup.less': 'Less',
  'popup.moreLinks.one': '{count} more link',
  'popup.moreLinks.other': '{count} more links',
  'popup.visited': 'Visited',
  'popup.want': 'Want to visit',
  'popup.completed': 'Completed',
  'popup.planned': 'Planned',
  'popup.countingRoutes': 'Counting routes…',
  'popup.noPlaces': 'No places',
  'popup.noRoutes': 'No routes',
  'popup.areaPlaces.one': '{count} place, {done} visited',
  'popup.areaPlaces.other': '{count} places, {done} visited',
  'popup.areaRoutes.one': '{count} route, {done} completed',
  'popup.areaRoutes.other': '{count} routes, {done} completed',
  'popup.deleteFailed': 'Delete failed: {message}',
  'popup.deletePlaceTitle': 'Delete place',
  'popup.deletePlaceBody': 'Delete "{name}"? This cannot be undone.',
  'popup.deleteRouteTitle': 'Delete route',
  'popup.deleteRouteBody': 'Delete "{name}" ({region})? This removes the GPX file.',

  'places.loading': 'Loading places…',
  'places.filter': 'Filter places…',
  'places.catalog': 'Catalog',
  'places.fromCatalog': 'From catalog',
  'places.notFromCatalog': 'Not from catalog',
  'places.updatesAvailable': 'Updates available',
  'places.groupByCategory': 'Group by category',
  'places.groupByCountry': 'Group by country',
  'places.reviewUpdates': 'Review updates',
  'places.showOnlyCategory': 'Show only this category on the map',
  'places.noCountry': 'Other',
  'places.catalogUpdated.one': 'Catalog updated this entry ({count} field). Click to review.',
  'places.catalogUpdated.other': 'Catalog updated this entry ({count} fields). Click to review.',
  'places.fromSiteCatalog': 'Imported from the site catalog',
  'places.orphan': 'No longer in the site catalog (the linked entry was removed)',

  'routes.loading': 'Loading routes…',
  'routes.filter': 'Filter routes…',
  'routes.completed': 'Completed',
  'routes.planned': 'Planned',
  'routes.groupByRegion': 'Group by region',
  'routes.showOnlyRegion': 'Show only this region on the map',

  'areas.filter': 'Filter areas…',
  'areas.empty': 'No areas yet.',
  'places.empty': 'No places yet.',
  'routes.empty': 'No routes yet.',
  'areas.placesCount.one': '{count} place',
  'areas.placesCount.other': '{count} places',
  'areas.routesCount.one': '{count} route',
  'areas.routesCount.other': '{count} routes',

  'history.title': 'History',
  'history.loading': 'Loading history…',
  'history.empty': 'No visited places or completed routes yet.',
  'history.noMatches': 'No matching history.',
  'history.filter': 'Filter history…',
  'history.addEither': 'Add place or route',
  'history.type': 'Type',
  'history.year': 'Year',
  'history.noDate': 'No date',
  'history.place': 'Place',
  'history.route': 'Route',

  'you.sharedMap': 'Viewing a shared map',
  'you.noAccount': 'No account',

  'signIn.signIn': 'Sign in',
  'signIn.register': 'Register',
  'signIn.username': 'Username',
  'signIn.password': 'Password',
  'signIn.passwordHint': 'At least 12 characters',
  'signIn.setupToken': 'Setup token',
  'signIn.setupTokenHint': 'Required for first registration. Check the API server logs.',
  'signIn.changeServer': 'Change server',
  'signIn.change': 'Change',
  'signIn.noServer': 'Use without a server',
  'signIn.noServerHint': 'Saved on this device only',
  'signIn.publicMaps': 'Public maps ({count})',

  'server.title': 'Connect to a server',
  'server.address': 'Server address',
  'server.addressPlaceholder': 'https://ferd.example.com',
  'server.insecure': 'Unencrypted connection (http). Your sign-in token will be sent in clear text. Only connect over a network you trust.',
  'server.connect': 'Connect',
  'server.connecting': 'Connecting…',
  'server.invalid': 'Enter a valid server address.',
  'server.unreachable': "Couldn't reach a Ferd server at that address.",
  'server.cantReach': "Couldn't reach {server}. Check the address or your connection.",

  'auth.signIn': 'Sign in',
  'auth.menu': 'Account menu',
  'auth.localMap': 'Local map',
  'auth.signedInAs': 'Signed in as {name}',
  'auth.settings': 'Settings',
  'auth.logs': 'Logs',
  'auth.about': 'About',
  'auth.connect': 'Connect to server',
  'auth.connectAbout': 'Sync across your devices',
  'auth.signOut': 'Sign out',
  'auth.reviewUpdates': 'Review updates',
  'auth.signOutTitle': 'Sign out?',
  'auth.signOutBody': 'You will need to sign in again to edit places, routes, or settings.',
  'auth.connectTitle': 'Connect to a server?',
  'auth.connectBody': 'The map on this device stays here and is not moved to the server. To take it with you, export a backup first and import it after signing in.',
  'auth.connectConfirm': 'Continue',
  'auth.networkError': 'Network error',
  'auth.offline': "You're offline. Changes not saved.",

  'about.unknownVersion': 'unknown',
  'about.build': 'build {build}',
  'about.version': 'Version',
  'about.source': 'Source',
  'about.license': 'License',
  'about.builtWith': 'Built with',
  'about.notices': 'All third-party notices',
  'about.mapData': 'Map data',

  'app.unreachable': "Can't reach the server, and this map hasn't been opened on this device before.",
  'app.notPublished': 'Map not found, or owner has not published it.',
  'app.loadFailed': 'Failed to load data',
  'app.otherTab': 'Ferd is open in another tab. Close it to finish updating.',
  'app.tabPlaces': 'Places',
  'app.skipToContent': 'Skip to content',
  'nav.back': 'Back',
  'nav.views': 'Views',
  'nav.map': 'Map',
  'nav.search': 'Search',
  'app.publicTitle': '{user} - {brand}',
  'app.tabRoutes': 'Routes',

  'pwa.offlineReadOnly': "You're offline. Showing the last loaded map.",
  'pwa.offlinePending.one': "You're offline. {count} change will sync when you reconnect.",
  'pwa.offlinePending.other': "You're offline. {count} changes will sync when you reconnect.",
  'pwa.offline': "You're offline. Changes save here and sync when you reconnect.",
  'pwa.updateAvailable': 'Update available.',
  'pwa.synced.one': 'Synced {count} change',
  'pwa.synced.other': 'Synced {count} changes',
  'pwa.refusedOnly.one': '{count} change was refused by the server',
  'pwa.refusedOnly.other': '{count} changes were refused by the server',
  'pwa.refused': '{msg}, {n} refused by the server',
  'pwa.kept': '{msg}. Kept on this device to save: {files}',

  'map.opacity': 'Opacity',
  'map.overlayOpacity': '{name} opacity',
  'mapFilter.title': 'Filters',
  'mapFilter.places': 'Places',
  'mapFilter.routes': 'Routes',
  'mapFilter.visited': 'Visited',
  'mapFilter.planned': 'Planned',
  'mapFilter.completed': 'Completed',
  'mapFilter.all': 'All',
  'mapFilter.reset': 'Reset',
  'mapFilter.status': 'Status',
  'mapFilter.categories': 'Categories',
  'mapFilter.regions': 'Regions',
  'mapFilter.shown': '{shown} of {total} shown',
  'mapFilter.hideAll': 'Hide all',
  'mapFilter.showAll': 'Show all',
  'mapFilter.credits': 'Map credits',
  'mapSearch.label': 'Search',
  'mapSearch.placeholder': 'Search...',
  'mapSearch.phonePlaceholder': 'Search places, areas and routes',
  'mapSearch.clear': 'Clear',
  'mapSearch.results': 'Results',
  'mapSearch.recent': 'Recent',
  'mapSearch.clearRecent': 'Clear',
  'mapSearch.noMatches': 'No matches',
  'mapSearch.hint': 'Find a place, area or route by name',
  'mapSearch.places': 'Places',
  'mapSearch.areas': 'Areas',
  'mapSearch.routes': 'Routes',
  'mapSearch.area': 'Area',
  'map.pickCoords': 'Click on the map to set coordinates (or click here to cancel)',
  'countries.noMatch': 'No matching country',

  'routeDetail.notes': 'Notes',
  'routeDetail.notFound': 'Route not found',
  'routeDetail.loadFailed': 'Could not load the route page. Check your connection and try again.',
  'routeDetail.notFoundCrumb': 'Not found',
  'routeDetail.edit': 'Edit',
  'routeDetail.elevation': 'Elevation',
  'routeDetail.wholeRoute': 'Whole route',
  'routeDetail.showWholeRoute': 'Show whole route',
  'routeDetail.bySegment': 'Elevation by segment',
  'routeDetail.bySegmentCount': 'Elevation by segment ({count})',
  'routeDetail.toggleGraph': 'Show or hide the graph',
  'routeDetail.noElevation': 'No elevation data available for this route',
  'routeDetail.expandMap': 'Expand map',
  'routeDetail.collapseMap': 'Collapse map',
  'routeDetail.start': 'Start',
  'routeDetail.end': 'End',
  'routeDetail.track': 'Track {n}',
  'routeDetail.segment': 'Segment {n}',

  'catalogUpdate.title': 'Update from catalog',
  'catalogUpdate.bulkTitle': 'Catalog updates ({n})',
  'catalogUpdate.noneAvailable': 'No catalog updates available.',
  'catalogUpdate.noneForPlace': 'No catalog updates for this place.',
  'catalogUpdate.none': '(none)',
  'catalogUpdate.fieldImage': 'Image',
  'catalogUpdate.fieldImageFocus': 'Image focus',
  'catalogUpdate.fieldImageCredit': 'Image credit',
  'catalogUpdate.clear': 'Clear',
  'catalogUpdate.checkAll': 'Check all',
  'catalogUpdate.uncheckAll': 'Uncheck all',
  'catalogUpdate.apply': 'Apply',
  'catalogUpdate.applyAll': 'Apply all',
  'catalogUpdate.keepAll': 'Keep all',
  'catalogUpdate.applying': 'Applying {i} of {n}…',
  'catalogUpdate.placeError': '{name}: {message}',
  'catalogUpdate.placeFailed': 'Could not update the place: {message}',
  'catalogUpdate.mapFailed': 'Could not show the changes on the map: {message}',
  'catalogUpdate.appliedWithErrors': 'Applied with errors:\n{errors}',

  'menu.open': 'Open',
  'menu.copyLink': 'Copy link',
  'menu.linkCopied': 'Link copied',
  'menu.copyPrompt': 'Copy this link:',
};

// The tables other than English load only when picked, so an English
// interface never fetches them. Until one arrives, t() reads English. The
// registry comes from the app/i18n-<tag>.js files, so a language is one file.
/** @type {Record<string, () => Promise<Record<string, string>>>} */
const LOADERS = {};
// Lower-case tag -> the registry's own spelling, so `pt-br` finds `pt-BR`.
/** @type {Record<string, string>} */
const CODES = Object.create(null);
/** @param {string} code @param {() => Promise<Record<string, string>>} load */
function addLoader(code, load) {
  LOADERS[code] = load;
  CODES[code.toLowerCase()] = code;
}
for (const [code, { load }] of Object.entries(REGISTRY)) addLoader(code, load);

/** @type {Record<string, Record<string, string>>} */
const TABLES = { en: STRINGS };

// The languages the setting offers, each named in itself so a reader finds
// their own whatever the UI is in now.
export const LANGUAGES = /** @type {[string, string][]} */ ([
  ['en', 'English'],
  ...Object.entries(REGISTRY).map(([code, { name }]) => [code, name]),
]);

// Adds a language's table without a file behind it, so a test can try a
// language the app does not ship.
/** @param {string} code @param {Record<string, string>} table */
export function registerTable(code, table) {
  delete TABLES[code];
  addLoader(code, () => Promise.resolve(table));
}

let active = 'en';

// The table code for one BCP 47 tag such as `pt-BR`, or null when none fits:
// the exact tag first, then its primary language. Nynorsk and the bare `no`
// read bokmål when no table of their own exists.
/** @param {string | null | undefined} tag @returns {string | null} */
export function findLanguage(tag) {
  const full = String(tag || '').toLowerCase().replace(/_/g, '-');
  const primary = full.split('-')[0];
  if (primary === 'en') return 'en';
  for (const key of [full, primary]) if (key in CODES) return /** @type {string} */ (CODES[key]);
  if ((primary === 'no' || primary === 'nn') && 'nb' in CODES) return 'nb';
  return null;
}

// The table code for a tag, English when nothing fits.
/** @param {string | null | undefined} tag */
export function matchLanguage(tag) {
  return findLanguage(tag) ?? 'en';
}

// The table for a browser's language list: the first tag, in the order the
// person ranked them, that any table fits. English when none does.
/** @param {ArrayLike<string> | null | undefined} tags */
export function pickLanguage(tags) {
  for (const tag of Array.from(tags || [])) {
    const code = findLanguage(tag);
    if (code) return code;
  }
  return 'en';
}

// Fetches a language's table once. A table that fails to load leaves t()
// on English, and the next call tries again.
/** @param {string} code @returns {Promise<void>} */
export function loadLanguage(code) {
  const lang = matchLanguage(code);
  if (lang in TABLES) return Promise.resolve();
  return LOADERS[lang]().then(table => { TABLES[lang] = table; });
}

// Resolves once the language's table is in, so text drawn after reads it.
/** @param {string} code @returns {Promise<void>} */
export function setLanguage(code) {
  const lang = matchLanguage(code);
  const loaded = loadLanguage(lang).catch(() => {});
  return loaded.then(() => {
    active = lang;
    if (typeof document !== 'undefined') document.documentElement.lang = active;
  });
}

// The active language, which is also the locale numbers and sorting use.
// Dates are not formatted by it: they are stored and shown as ISO 8601
// (2026-11-08) in every language, which reads the same in both.
export function language() { return active; }

/** @type {Record<string, Intl.Collator>} */
const collators = {};
/** The one collator for names shown in the active language, so lists sort by Ferd's language rather than the browser's. */
export function nameCollator() {
  return collators[active] ??= new Intl.Collator(active, { sensitivity: 'base' });
}
/** Compares two shown names in the active language. @param {string} a @param {string} b */
export function compareNames(a, b) { return nameCollator().compare(a || '', b || ''); }

// The text for an API error: the translation of its stable `code` when the
// app has one, else the server's own message (an unknown code, or an older
// server that sends none).
/** @param {{ error?: string, code?: string } | null | undefined} data @param {number} [status] */
export function apiError(data, status) {
  const key = data && data.code ? 'err.' + data.code : '';
  if (key && lookup(key) !== undefined) return t(key);
  return (data && data.error) || ('HTTP ' + status);
}

/** @param {string} k @param {string} lang */
function lookupIn(k, lang) {
  const table = TABLES[lang];
  return table && k in table ? table[k] : undefined;
}

// The plural category a language gives a count: one, few, many, other...
/** @param {string} lang @param {number} count */
function category(lang, count) {
  try { return new Intl.PluralRules(lang).select(count); } catch { return 'other'; }
}

// A key's template. With a count, the form is the active language's plural
// category for it, then its .other, then the bare key. A key the active table
// lacks falls back to English, whose forms are chosen by English rules.
/** @param {string} key @param {number} [count] */
function lookup(key, count) {
  for (const lang of active === 'en' ? ['en'] : [active, 'en']) {
    if (typeof count === 'number') {
      const found = lookupIn(key + '.' + category(lang, count), lang) ?? lookupIn(key + '.other', lang);
      if (found !== undefined) return found;
    }
    const plain = lookupIn(key, lang);
    if (plain !== undefined) return plain;
  }
  return undefined;
}

// Splits a template at its {name} slots, so a slot can hold a vnode as well
// as text. A numeric `count` var picks the key's plural form for the language.
/** @param {string} key @param {Record<string, unknown>} [vars] */
function parts(key, vars) {
  const template = lookup(key, vars && typeof vars.count === 'number' ? vars.count : undefined) ?? key;
  return template.split(/\{(\w+)\}/).map((piece, i) => {
    if (i % 2 === 0) return piece;
    return vars && piece in vars ? vars[piece] : '{' + piece + '}';
  }).filter(piece => piece !== '');
}

/** @param {string} key @param {Record<string, unknown>} [vars] */
export function t(key, vars) {
  return parts(key, vars).join('');
}

// Like t, but the vars may be vnodes: returns the pieces for a template to
// render, for text that wraps a part of itself in an element.
/** @param {string} key @param {Record<string, unknown>} [vars] */
export function tx(key, vars) {
  return parts(key, vars);
}

export const stringKeys = () => Object.keys(STRINGS);

// One language's own table, without the English fallback, for the parity test.
/** @param {string} code */
export const stringTable = code => loadLanguage(code).then(() => ({ ...TABLES[code] }));
