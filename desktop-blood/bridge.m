// Cocoa protocols deliver Objective-C blocks. The Blood entry point owns the
// application, menus, window and web view, and decides how to route links.
#import "bridge.h"
#import <Carbon/Carbon.h>

extern int32_t hb_destination(const char *, const char *, int64_t);
extern double hb_zoom(double, int64_t);

// Only the empty space next to the traffic lights is draggable. WKWebView
// doesn't implement Electron's -webkit-app-region. Keep the system buttons,
// sidebar resizer, links and text selection under their original hit testing.
@interface HBWindow : NSWindow
@property(nonatomic, retain) NSEvent *pressed;
@end

// The smoke test starts without a session, so it never touches anyone's account.
@interface HBConfiguration : WKWebViewConfiguration
@end
@implementation HBConfiguration
- (instancetype)init {
    if ((self = [super init]) && getenv("HOMEBASE_SMOKE")) self.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    return self;
}
@end

@implementation HBWindow
- (BOOL)isDragPoint:(NSPoint)point {
    if (self.styleMask & NSWindowStyleMaskFullScreen) return NO;
    WKWebView *web = (WKWebView *)self.contentView;
    if (![web isKindOfClass:WKWebView.class]) return NO;
    if (![web.URL.host isEqualToString:@"homebase.dashboard-exit.com"]) return NO;
    CGFloat zoom = web.pageZoom;
    CGFloat width = NSWidth(web.bounds);
    CGFloat top = NSHeight(web.bounds) - point.y;
    // The sidebar is at least 190 CSS px wide. The compact header reserves
    // min(150px, 21vw) before the logo. Leave the edge free for resizing.
    CGFloat end = width <= 760 * zoom ? MIN(150 * zoom, width * .21) : 182 * zoom;
    return point.x >= 82 && point.x < end && top >= 1 && top < MIN(36 * zoom, 36);
}

- (void)sendEvent:(NSEvent *)event {
    if (event.type == NSEventTypeLeftMouseDown) self.pressed = event;
    if (event.type == NSEventTypeLeftMouseDown && !self.attachedSheet &&
        [self isDragPoint:event.locationInWindow]) {
        if (event.clickCount == 2) [self performZoom:nil];
        else [self performWindowDragWithEvent:event];
        return;
    }
    [super sendEvent:event];
}

// The page reports an empty spot in its top bar just after the mouse press.
- (void)dragFromPage:(BOOL)zoom {
    if (self.styleMask & NSWindowStyleMaskFullScreen) return;
    if (zoom) [self performZoom:nil];
    else if (self.pressed && (NSEvent.pressedMouseButtons & 1)) [self performWindowDragWithEvent:self.pressed];
}
@end

static NSColor *windowColor(void) {
    return [NSColor colorWithName:nil dynamicProvider:^NSColor *(NSAppearance *look) {
        BOOL dark = [[look bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]]
            isEqual:NSAppearanceNameDarkAqua];
        return dark ? [NSColor colorWithSRGBRed:0x16 / 255. green:0x19 / 255. blue:0x1a / 255. alpha:1]
                    : [NSColor colorWithSRGBRed:0xf6 / 255. green:0xf8 / 255. blue:0xf2 / 255. alpha:1];
    }];
}

static NSString *clockText(double ms) {
    long total = MAX(0, (long)ceil(ms / 1000));
    return total >= 3600 ? [NSString stringWithFormat:@"%ld:%02ld:%02ld", total / 3600, total % 3600 / 60, total % 60]
                         : [NSString stringWithFormat:@"%02ld:%02ld", total / 60, total % 60];
}

static NSString *text(id value) { return [value isKindOfClass:NSString.class] ? value : nil; }
static NSNumber *number(id value) { return [value isKindOfClass:NSNumber.class] ? value : nil; }
static NSDictionary *object(id value) { return [value isKindOfClass:NSDictionary.class] ? value : nil; }
static NSArray *list(id value) { return [value isKindOfClass:NSArray.class] ? value : nil; }

static const struct { NSString *name; UInt32 key, modifiers; } hotkeys[] = {
    {@"CommandOrControl+Shift+Space", kVK_Space, cmdKey | shiftKey},
    {@"CommandOrControl+Alt+J", kVK_ANSI_J, cmdKey | optionKey},
    {@"Alt+Shift+H", kVK_ANSI_H, optionKey | shiftKey},
};

@interface HBDelegate : NSObject <NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKDownloadDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate>
@property(nonatomic, assign) WKWebView *webView;
@property(nonatomic, retain) NSMutableArray<HBWindow *> *windows;
@property(nonatomic, retain) HBWindow *capture;
@property(nonatomic, retain) NSStatusItem *tray;
@property(nonatomic, retain) NSDictionary *focus;
@property(nonatomic, retain) NSTimer *focusTimer;
@property(nonatomic) NSInteger unread;
@property(nonatomic, retain) HBUpdater *updater;
@property(nonatomic, retain) HBLogin *login;
@property(nonatomic, copy) void (^loginReply)(BOOL ok);
@property(nonatomic, copy) NSString *hotkey;
@property(nonatomic) EventHotKeyRef hotkeyRef;
@property(nonatomic) NSUInteger loading;
@property(nonatomic) BOOL restarting;
- (void)showCapture;
@end

static OSStatus hotkeyPressed(EventHandlerCallRef next, EventRef event, void *delegate) {
    [(HBDelegate *)delegate showCapture];
    return noErr;
}

@implementation HBDelegate

// --- Starting, windows and closing ---

- (void)setWebView:(WKWebView *)web {
    _webView = web;
    self.windows = [NSMutableArray array];
    [self prepare:web main:YES];
}

- (void)prepare:(WKWebView *)web main:(BOOL)main {
    NSBundle *bundle = NSBundle.mainBundle;
    NSDictionary *config = @{@"origin":HBHome, @"platform":@"darwin", @"main":@(main),
                             @"version":[bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"]};
    NSString *json = [[[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:config options:0 error:nil]
                                           encoding:NSUTF8StringEncoding] autorelease];
    NSString *bridge = [NSString stringWithContentsOfURL:[bundle URLForResource:@"bridge" withExtension:@"js"]
                                                encoding:NSUTF8StringEncoding error:nil];
    NSString *source = [NSString stringWithFormat:@"(()=>{const hbConfig=%@;%@})()", json, bridge];
    WKUserScript *script = [[WKUserScript alloc] initWithSource:source injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                               forMainFrameOnly:YES];
    WKUserContentController *content = web.configuration.userContentController;
    [content addUserScript:script];
    [script release];
    [content addScriptMessageHandler:self name:@"homebase"];
    // Notifications and the focus timer continue after the window is closed.
    web.configuration.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
    web.underPageBackgroundColor = windowColor();
    web.navigationDelegate = self;
    web.UIDelegate = self;
}

- (void)applicationWillFinishLaunching:(NSNotification *)note {
    [self applyTheme:[NSUserDefaults.standardUserDefaults stringForKey:@"theme"]];
}

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    self.webView.window.backgroundColor = windowColor();
    self.webView.window.delegate = self;
    self.login = [[[HBLogin alloc] init] autorelease];
    self.updater = [[[HBUpdater alloc] init] autorelease];
    self.updater.changed = ^(NSDictionary *state) { [self tell:@"update" data:state]; };
    [self createTray];
    [NSTimer scheduledTimerWithTimeInterval:45 repeats:YES block:^(NSTimer *timer) { [self wake]; }];
    [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(wake) name:NSWorkspaceDidWakeNotification object:nil];
    [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(wake) name:NSWorkspaceSessionDidBecomeActiveNotification object:nil];
    if (getenv("HOMEBASE_SMOKE")) return;

    EventTypeSpec pressed = {kEventClassKeyboard, kEventHotKeyPressed};
    InstallApplicationEventHandler(hotkeyPressed, 1, &pressed, self, NULL);
    [self registerHotkey:[NSUserDefaults.standardUserDefaults stringForKey:@"hotkey"] ?: @""];
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    center.delegate = self;
    [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound
                          completionHandler:^(BOOL granted, NSError *error) {}];
    [NSTimer scheduledTimerWithTimeInterval:5 repeats:NO block:^(NSTimer *timer) { [self.updater check:nil]; }];
    [NSTimer scheduledTimerWithTimeInterval:4 * 3600 repeats:YES block:^(NSTimer *timer) { [self.updater check:nil]; }];
}

- (void)applicationDidBecomeActive:(NSNotification *)note { [self wake]; }
- (void)wake { [self tell:@"wake" data:nil]; }

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return NO; }

- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    if (!visible) [self showMain];
    return YES;
}

- (void)applicationWillTerminate:(NSNotification *)note {
    if (!self.restarting) [self.updater swap];
}

- (void)windowWillClose:(NSNotification *)note {
    HBWindow *window = note.object;
    if (window == self.webView.window) return;
    [((WKWebView *)window.contentView).configuration.userContentController removeScriptMessageHandlerForName:@"homebase"];
    if (window == self.capture) self.capture = nil;
    [[window retain] autorelease];
    [self.windows removeObject:window];
}

- (void)showMain {
    [self.webView.window makeKeyAndOrderFront:nil];
    [NSApp activate];
}

- (WKWebView *)active {
    NSView *view = NSApp.keyWindow.contentView;
    return [view isKindOfClass:WKWebView.class] ? (WKWebView *)view : self.webView;
}

- (HBWindow *)openWindow:(NSString *)path {
    NSURL *url = [NSURL URLWithString:[HBHome stringByAppendingString:path]];
    if (![path hasPrefix:@"/"] || [path hasPrefix:@"//"] || ![url.host isEqual:HBHost]) return nil;
    BOOL small = [path hasPrefix:@"/vastleggen"];
    NSRect base = self.webView.window.frame;
    NSRect frame = small ? NSMakeRect(0, 0, 530, 620) : NSMakeRect(0, 0, MIN(NSWidth(base), 1100), NSHeight(base));
    HBWindow *window = [[[HBWindow alloc] initWithContentRect:frame styleMask:self.webView.window.styleMask & ~NSWindowStyleMaskFullScreen
                                                      backing:NSBackingStoreBuffered defer:NO] autorelease];
    window.releasedWhenClosed = NO;
    window.title = @"Homebase Blood";
    window.titleVisibility = NSWindowTitleHidden;
    window.titlebarAppearsTransparent = YES;
    window.contentMinSize = NSMakeSize(380, 500);
    window.backgroundColor = windowColor();
    window.delegate = self;
    if (small) [window center];
    else {
        CGFloat offset = 28 * (self.windows.count % 6 + 1);
        [window setFrameTopLeftPoint:NSMakePoint(NSMinX(base) + offset, NSMaxY(base) - offset)];
    }
    WKWebViewConfiguration *config = [[[WKWebViewConfiguration alloc] init] autorelease];
    config.applicationNameForUserAgent = self.webView.configuration.applicationNameForUserAgent;
    WKWebView *web = [[[WKWebView alloc] initWithFrame:frame configuration:config] autorelease];
    [self prepare:web main:NO];
    web.allowsBackForwardNavigationGestures = YES;
    window.contentView = web;
    [self.windows addObject:window];
    [web loadRequest:[NSURLRequest requestWithURL:url]];
    [window makeFirstResponder:web];
    [window makeKeyAndOrderFront:nil];
    return window;
}

- (void)showCapture {
    if (self.capture) {
        [self.capture deminiaturize:nil];
        [self.capture makeKeyAndOrderFront:nil];
    } else self.capture = [self openWindow:@"/vastleggen?venster=1"];
    [NSApp activate];
}

// --- Messages to and from the page (bridge.ts) ---

- (void)tell:(NSString *)type data:(id)data to:(WKWebView *)web {
    if (![web.URL.host isEqual:HBHost]) return;
    [web callAsyncJavaScript:@"if (location.origin === origin) window.hbNative?.(type, data)"
                   arguments:@{@"origin":HBHome, @"type":type, @"data":data ?: NSNull.null}
                     inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}

- (void)tell:(NSString *)type data:(id)data {
    [self tell:type data:data to:self.webView];
    if ([type isEqual:@"update"])
        for (HBWindow *window in self.windows) [self tell:type data:data to:(WKWebView *)window.contentView];
}

- (void)userContentController:(WKUserContentController *)content didReceiveScriptMessage:(WKScriptMessage *)message {
    WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
    NSDictionary *body = object(message.body);
    NSString *type = text(body[@"type"]);
    WKWebView *web = message.webView;
    if (!web || !type || !message.frameInfo.mainFrame || ![origin.protocol isEqual:@"https"]
        || ![origin.host isEqual:HBHost] || (origin.port && origin.port != 443)) return;
    NSDictionary *data = object(body[@"data"]);
    BOOL main = web == self.webView;
    void (^reply)(id) = ^(id value) {
        if (number(body[@"id"])) [self tell:@"reply" data:@{@"id":body[@"id"], @"value":value} to:web];
    };

    if ([type isEqual:@"zoom"]) web.pageZoom = MAX(.5, MIN(2, number(data[@"percent"]).doubleValue / 100));
    else if ([type isEqual:@"drag"]) [(HBWindow *)web.window dragFromPage:number(data[@"double"]).boolValue];
    else if ([type isEqual:@"print"]) [self print:web];
    else if ([type isEqual:@"edit"])
        [NSApp sendAction:[data[@"command"] isEqual:@"redo"] ? NSSelectorFromString(@"redo:") : NSSelectorFromString(@"undo:") to:nil from:nil];
    else if ([type isEqual:@"open"]) { if (text(data[@"path"])) [self openWindow:data[@"path"]]; }
    else if ([type isEqual:@"theme"]) {
        [self applyTheme:text(data[@"theme"])];
        [NSUserDefaults.standardUserDefaults setObject:text(data[@"theme"]) ?: @"systeem" forKey:@"theme"];
    }
    else if ([type isEqual:@"hotkey"]) {
        NSString *wanted = text(data[@"key"]);
        BOOL ok = wanted ? [self registerHotkey:wanted] : YES;
        if (wanted && ok) [NSUserDefaults.standardUserDefaults setObject:wanted forKey:@"hotkey"];
        NSMutableArray *options = [NSMutableArray array];
        for (size_t i = 0; i < sizeof hotkeys / sizeof *hotkeys; ++i) [options addObject:hotkeys[i].name];
        reply(@{@"ok":@(ok), @"current":self.hotkey ?: @"", @"options":options});
    }
    else if ([type isEqual:@"update"]) {
        NSString *action = text(data[@"do"]);
        if ([action isEqual:@"check"]) [self.updater check:reply];
        else {
            reply(self.updater.state ?: @{@"status":@"idle"});
            if ([action isEqual:@"install"]) [self restart];
        }
    }
    else if ([type isEqual:@"login"]) reply(@{@"ok":@([self startLogin:data])});
    else if ([type isEqual:@"notify"]) [self notify:data];
    else if (main && [type isEqual:@"tray"]) [self drawTray:data];
    else if (main && [type isEqual:@"focus"]) { self.focus = data; [self drawClock]; }
    else if (main && [type isEqual:@"menu"]) {
        [self fill:[NSApp.mainMenu itemWithTitle:T(@"blood.ga")].submenu rows:list(data[@"go"]) keep:0];
        // The version and the browser link stay at the bottom.
        [self fill:[NSApp.mainMenu itemWithTitle:T(@"blood.hulp")].submenu rows:list(data[@"help"]) keep:2];
    }
}

- (void)applyTheme:(NSString *)theme {
    NSApp.appearance = [theme isEqual:@"donker"] ? [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua]
        : [theme isEqual:@"licht"] ? [NSAppearance appearanceNamed:NSAppearanceNameAqua] : nil;
}

- (BOOL)registerHotkey:(NSString *)wanted {
    if ([wanted isEqual:self.hotkey]) return YES;
    EventHotKeyRef next = NULL;
    BOOL known = wanted.length == 0;
    for (size_t i = 0; i < sizeof hotkeys / sizeof *hotkeys; ++i) {
        if (![hotkeys[i].name isEqual:wanted]) continue;
        EventHotKeyID name = {'HBLD', (UInt32)i + 1};
        known = RegisterEventHotKey(hotkeys[i].key, hotkeys[i].modifiers, name, GetApplicationEventTarget(),
                                    kEventHotKeyExclusive, &next) == noErr;
    }
    if (!known) return NO;
    if (self.hotkeyRef) UnregisterEventHotKey(self.hotkeyRef);
    self.hotkeyRef = next;
    self.hotkey = wanted;
    return YES;
}

- (void)print:(WKWebView *)web {
    NSPrintOperation *operation = [web printOperationWithPrintInfo:NSPrintInfo.sharedPrintInfo];
    operation.view.frame = web.bounds;
    [operation runOperationModalForWindow:web.window delegate:nil didRunSelector:NULL contextInfo:NULL];
}

- (BOOL)startLogin:(NSDictionary *)data {
    NSString *state = text(data[@"state"]), *query = text(data[@"query"]);
    if (state.length < 16 || !query.length || query.length > 1000) return NO;
    int port = [self.login listenForState:state code:^(NSString *code, void (^answer)(BOOL)) {
        if (self.loginReply) self.loginReply(NO);
        self.loginReply = answer;
        void (^mine)(BOOL) = self.loginReply;
        [self showMain];
        [self tell:@"code" data:@{@"code":code}];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            if (self.loginReply == mine) [self finishLogin:NO];
        });
    }];
    if (!port) return NO;
    NSString *url = [NSString stringWithFormat:@"%@/desktop/login?poort=%d&%@", HBHome, port, query];
    return [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:url]];
}

- (void)finishLogin:(BOOL)ok {
    if (!self.loginReply) return;
    self.loginReply(ok);
    self.loginReply = nil;
}

// --- Notifications, menu bar and menus ---

- (void)notify:(NSDictionary *)data {
    NSString *title = text(data[@"title"]), *name = text(data[@"id"]);
    if (!title.length || !name.length || getenv("HOMEBASE_SMOKE")) return;
    UNMutableNotificationContent *content = [[[UNMutableNotificationContent alloc] init] autorelease];
    content.title = title;
    content.body = text(data[@"body"]) ?: @"";
    content.sound = UNNotificationSound.defaultSound;
    content.userInfo = @{@"id":name};
    [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:
        [UNNotificationRequest requestWithIdentifier:NSUUID.UUID.UUIDString content:content trigger:nil] withCompletionHandler:nil];
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center willPresentNotification:(UNNotification *)notification
    withCompletionHandler:(void (^)(UNNotificationPresentationOptions))done {
    done(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center didReceiveNotificationResponse:(UNNotificationResponse *)response
    withCompletionHandler:(void (^)(void))done {
    NSString *name = text(response.notification.request.content.userInfo[@"id"]);
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([name isEqual:@"update"]) [self restart];
        else if (name) {
            [self showMain];
            [self tell:@"act" data:name];
        }
        done();
    });
}

- (void)createTray {
    self.tray = [NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    NSImage *image = [NSImage imageNamed:@"trayTemplate"];
    image.size = NSMakeSize(18, 18); // The PNG says 300 dpi, which would make it 4 points.
    image.template = YES;
    self.tray.button.image = image;
    self.tray.button.imagePosition = NSImageLeading;
    self.tray.button.font = [NSFont monospacedDigitSystemFontOfSize:NSFont.systemFontSize weight:NSFontWeightRegular];
    self.tray.menu = [[[NSMenu alloc] initWithTitle:@""] autorelease];
    [self fill:self.tray.menu rows:@[@{@"label":T(@"blood.open"), @"do":@"show"}, @{@"label":T(@"blood.stop"), @"do":@"quit"}] keep:0];
    [self drawClock];
}

- (void)drawTray:(NSDictionary *)data {
    self.unread = MAX(0, number(data[@"unread"]).integerValue);
    [self fill:self.tray.menu rows:list(data[@"rows"]) keep:0];
    NSApp.dockTile.badgeLabel = self.unread ? [self unreadText] : nil;
    [self drawClock];
}

- (NSString *)unreadText { return self.unread > 99 ? @"99+" : [NSString stringWithFormat:@"%ld", (long)self.unread]; }

- (void)drawClock {
    NSNumber *paused = number(self.focus[@"pausedMs"]), *end = number(self.focus[@"endsAt"]), *start = number(self.focus[@"startedAt"]);
    double now = NSDate.date.timeIntervalSince1970 * 1000;
    NSString *title = self.unread ? [self unreadText] : @"";
    if (self.focus) {
        double ms = paused ? paused.doubleValue : end ? end.doubleValue - now : start ? now - start.doubleValue : 0;
        title = [clockText(ms) stringByAppendingString:paused ? @" \u23F8\uFE0E" : @""];
    }
    self.tray.button.title = title;
    self.tray.button.toolTip = self.focus ? [@"Homebase Blood · " stringByAppendingString:text(self.focus[@"label"]) ?: @""] : @"Homebase Blood";
    BOOL run = self.focus && !paused;
    if (run && !self.focusTimer) {
        self.focusTimer = [NSTimer timerWithTimeInterval:1 repeats:YES block:^(NSTimer *timer) { [self drawClock]; }];
        // Keep counting while the menu is open.
        [NSRunLoop.mainRunLoop addTimer:self.focusTimer forMode:NSRunLoopCommonModes];
    } else if (!run && self.focusTimer) {
        [self.focusTimer invalidate];
        self.focusTimer = nil;
    }
}

- (void)fill:(NSMenu *)menu rows:(NSArray *)rows keep:(NSInteger)keep {
    if (!menu || !rows) return;
    while (menu.numberOfItems > keep) [menu removeItemAtIndex:0];
    NSInteger index = 0;
    for (id value in rows) {
        NSDictionary *row = object(value);
        if (!row) {
            [menu insertItem:NSMenuItem.separatorItem atIndex:index++];
            continue;
        }
        NSInteger mods = number(row[@"mods"]).integerValue;
        NSEventModifierFlags flags = (mods & 1 ? NSEventModifierFlagCommand : 0) | (mods & 2 ? NSEventModifierFlagShift : 0)
            | (mods & 4 ? NSEventModifierFlagOption : 0) | (mods & 8 ? NSEventModifierFlagControl : 0);
        BOOL off = number(row[@"off"]).boolValue;
        NSMenuItem *item = [menu insertItemWithTitle:text(row[@"label"]) ?: @"" action:off ? NULL : @selector(menuRow:)
                                       keyEquivalent:text(row[@"key"]) ?: @"" atIndex:index++];
        item.keyEquivalentModifierMask = flags;
        item.target = self;
        item.representedObject = row;
    }
}

- (void)menuRow:(NSMenuItem *)sender {
    NSDictionary *row = sender.representedObject;
    NSString *action = text(row[@"do"]), *name = text(row[@"id"]);
    if ([action isEqual:@"show"]) [self showMain];
    else if ([action isEqual:@"quit"]) [NSApp terminate:nil];
    else if ([action isEqual:@"update"]) [self checkForUpdates:nil];
    else if ([action isEqual:@"capture"]) [self showCapture];
    else if ([action isEqual:@"back"]) [self.active goBack];
    else if ([action isEqual:@"forward"]) [self.active goForward];
    else if (name) {
        if (![name hasPrefix:@"focus:"] && ![name isEqual:@"gelezen"]) [self showMain];
        [self tell:@"act" data:name];
        // Outside Homebase, such as on the sign-in page, load the address itself.
        if (![self.webView.URL.host isEqual:HBHost] && [text(row[@"href"]) hasPrefix:@"/"])
            [self.webView loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[HBHome stringByAppendingString:row[@"href"]]]]];
    }
}

// The fixed menu from main.blood, also before the page has loaded.
- (void)navigate:(NSMenuItem *)sender {
    NSURLRequest *request = sender.representedObject;
    [self showMain];
    if ([self.webView.URL.host isEqual:HBHost])
        [self tell:@"act" data:[@"go:" stringByAppendingString:request.URL.path]];
    else [self.webView loadRequest:request];
}

- (void)editCommand:(NSMenuItem *)sender {
    WKWebView *web = self.active;
    SEL action = sender.tag ? NSSelectorFromString(@"redo:") : NSSelectorFromString(@"undo:");
    if (NSApp.keyWindow.contentView == web && [web.URL.host isEqual:HBHost])
        [self tell:@"edit" data:@{@"command":sender.tag ? @"redo" : @"undo"} to:web];
    else [NSApp sendAction:action to:nil from:sender];
}

- (void)changeZoom:(NSMenuItem *)sender {
    WKWebView *web = self.active;
    web.pageZoom = hb_zoom(web.pageZoom, sender.tag);
    [self tell:@"zoom" data:@{@"percent":@((NSInteger)round(web.pageZoom * 100))} to:web];
}

- (void)openInBrowser:(id)sender {
    NSURL *url = self.webView.URL;
    [NSWorkspace.sharedWorkspace openURL:[url.host isEqual:HBHost] ? url : [NSURL URLWithString:HBHome]];
}

// --- Updates ---

- (void)restart {
    if (![self.updater swap]) return;
    self.restarting = YES;
    [self.updater relaunchAfterExit];
    [NSApp terminate:nil];
}

- (NSModalResponse)ask:(NSString *)title detail:(NSString *)detail buttons:(NSArray<NSString *> *)buttons {
    NSAlert *alert = [[[NSAlert alloc] init] autorelease];
    alert.messageText = title;
    alert.informativeText = detail ?: @"";
    for (NSString *button in buttons) [alert addButtonWithTitle:button];
    [NSApp activate];
    return [alert runModal];
}

- (void)checkForUpdates:(id)sender {
    [self.updater check:^(NSDictionary *state) {
        NSString *status = state[@"status"], *version = state[@"version"];
        if ([status isEqual:@"none"])
            [self ask:T(@"blood.nieuwste") detail:[@"Homebase Blood " stringByAppendingString:version] buttons:@[T(@"blood.ok")]];
        else if ([status isEqual:@"ready"]) {
            if ([self ask:[NSString stringWithFormat:T(@"blood.klaarTitel"), version] detail:T(@"blood.klaarUitleg")
                  buttons:@[T(@"blood.herstart"), T(@"blood.later")]] == NSAlertFirstButtonReturn) [self restart];
        } else if ([status isEqual:@"downloading"])
            [self ask:[NSString stringWithFormat:T(@"blood.bezigTitel"), version] detail:T(@"blood.bezigUitleg") buttons:@[T(@"blood.ok")]];
        else if ([status isEqual:@"error"]) {
            BOOL move = [state[@"message"] isEqual:T(@"blood.verplaats")];
            if ([self ask:T(@"blood.mislukt") detail:move ? state[@"message"] : T(@"blood.misluktUitleg")
                  buttons:@[T(@"blood.ok"), T(@"blood.download")]] == NSAlertSecondButtonReturn)
                [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:HBHome @"/download"]];
        }
    }];
}

// --- Web content ---

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if (action.targetFrame && !action.targetFrame.mainFrame) {
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    if (action.shouldPerformDownload && [url.scheme isEqualToString:@"blob"]) {
        decide(WKNavigationActionPolicyDownload);
        return;
    }
    int route = hb_destination(url.scheme.lowercaseString.UTF8String ?: "",
                               url.host.lowercaseString.UTF8String ?: "",
                               url.port ? url.port.longLongValue : -1);
    if (route == 1 && !url.user && !url.password) {
        if (action.shouldPerformDownload) {
            decide(WKNavigationActionPolicyDownload);
        } else if (!action.targetFrame) {
            decide(WKNavigationActionPolicyCancel);
            [web loadRequest:action.request];
        } else {
            decide(WKNavigationActionPolicyAllow);
        }
        return;
    }
    decide(WKNavigationActionPolicyCancel);
    if (route == 2)
        [NSWorkspace.sharedWorkspace openURL:url];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
    NSHTTPURLResponse *http = (NSHTTPURLResponse *)response.response;
    BOOL attachment = [http isKindOfClass:NSHTTPURLResponse.class] &&
        [[http valueForHTTPHeaderField:@"Content-Disposition"].lowercaseString hasPrefix:@"attachment"];
    decide(response.forMainFrame && (attachment || !response.canShowMIMEType)
        ? WKNavigationResponsePolicyDownload : WKNavigationResponsePolicyAllow);
}

- (void)webView:(WKWebView *)web navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    download.delegate = self;
}

- (void)webView:(WKWebView *)web navigationResponse:(WKNavigationResponse *)response didBecomeDownload:(WKDownload *)download {
    download.delegate = self;
}

- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
    suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))done {
    NSSavePanel *panel = NSSavePanel.savePanel;
    panel.nameFieldStringValue = name.lastPathComponent;
    [panel beginSheetModalForWindow:download.webView.window ?: self.webView.window completionHandler:^(NSModalResponse result) {
        done(result == NSModalResponseOK ? panel.URL : nil);
    }];
}

- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)data {
    if (error.code != NSURLErrorCancelled) [NSApp presentError:error];
}

- (void)webView:(WKWebView *)web runOpenPanelWithParameters:(WKOpenPanelParameters *)options
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.allowsMultipleSelection = options.allowsMultipleSelection;
    panel.canChooseDirectories = options.allowsDirectories;
    [panel beginSheetModalForWindow:web.window completionHandler:^(NSModalResponse result) {
        done(result == NSModalResponseOK ? panel.URLs : nil);
    }];
}

- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame
    completionHandler:(void (^)(void))done {
    [self ask:message detail:nil buttons:@[T(@"blood.ok")]];
    done();
}

- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame
    completionHandler:(void (^)(BOOL))done {
    done([self ask:message detail:nil buttons:@[T(@"blood.ok"), T(@"borden.annuleren")]] == NSAlertFirstButtonReturn);
}

// window.close() in the quick capture window.
- (void)webViewDidClose:(WKWebView *)web {
    if (web != self.webView) [web.window close];
}

- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
    if (web != self.webView || ![web.URL.host isEqual:HBHost] || getenv("HOMEBASE_SMOKE")) return;
    NSUInteger current = ++_loading;
    NSURL *url = web.URL;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (current != self.loading || !web.loading || web.window.attachedSheet || !web.window.visible) return;
        NSAlert *alert = [[[NSAlert alloc] init] autorelease];
        alert.messageText = T(@"verbinding.traag");
        alert.informativeText = T(@"verbinding.wachttijd");
        [alert addButtonWithTitle:T(@"verbinding.wachten")];
        [alert addButtonWithTitle:T(@"verbinding.herladen")];
        [alert beginSheetModalForWindow:web.window completionHandler:^(NSModalResponse result) {
            if (result == NSAlertSecondButtonReturn) [web loadRequest:[NSURLRequest requestWithURL:url]];
        }];
    });
}

- (void)stopWaiting:(WKWebView *)web {
    if (web != self.webView) return;
    ++_loading;
    NSWindow *sheet = web.window.attachedSheet;
    if (sheet && ![sheet isKindOfClass:NSSavePanel.class]) [web.window endSheet:sheet returnCode:NSModalResponseCancel];
}

// The same offline page as the Electron app. It retries when the connection returns.
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code == NSURLErrorCancelled || ([error.domain isEqualToString:@"WebKitErrorDomain"] && error.code == 102)) return;
    if (getenv("HOMEBASE_SMOKE")) { NSLog(@"WebKit error %ld", (long)error.code); exit(1); }
    [self stopWaiting:web];
    if (web == self.webView) [self finishLogin:NO];
    NSURL *failed = error.userInfo[NSURLErrorFailingURLErrorKey];
    NSURLComponents *base = [NSURLComponents componentsWithString:HBHome @"/"];
    base.queryItems = @[[NSURLQueryItem queryItemWithName:@"terug" value:[failed.host isEqual:HBHost] ? failed.absoluteString : HBHome],
                        [NSURLQueryItem queryItemWithName:@"code" value:error.localizedDescription ?: @""]];
    NSString *page = [NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"offline" withExtension:@"html"]
                                              encoding:NSUTF8StringEncoding error:nil];
    [web loadHTMLString:page baseURL:base.URL];
}

- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailProvisionalNavigation:navigation withError:error];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web { [web reload]; }

// Read-only smoke test of the packaged app, including a real AppKit menu action.
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    [self stopWaiting:web];
    if (web == self.webView && self.loginReply && [web.URL.host isEqual:HBHost] && ![web.URL.path hasPrefix:@"/desktop/"])
        [self finishLogin:![web.URL.path hasPrefix:@"/login"]];
    if (!getenv("HOMEBASE_SMOKE")) return;
    // The site may still forward to the sign-in page. That navigation ends this check and starts a new one.
    static NSUInteger round = 0;
    const NSUInteger current = ++round;
    if (current == 1) dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        NSLog(@"Homebase Blood smoke: FAILED; timeout at %@", web.URL.path);
        exit(1);
    });
    NSMenu *view = [NSApp.mainMenu itemWithTitle:T(@"blood.weergave")].submenu;
    [view performActionForItemAtIndex:[view indexOfItemWithTitle:T(@"blood.groter")]];
    BOOL zoom = web.pageZoom > 1.09;
    [view performActionForItemAtIndex:[view indexOfItemWithTitle:T(@"blood.normaal")]];
    [web callAsyncJavaScript:
        @"const ready=()=>{const app=window.homebaseDesktop;return "
         "/HomebaseBlood\\/[0-9.]+ \\(darwin\\)/.test(navigator.userAgent) && !navigator.userAgent.includes('HomebaseDesktop/') && "
         "app?.platform==='darwin' && /^[0-9.]+$/.test(app.version) && typeof window.hbNative==='function' && "
         "document.title.includes('Homebase') && !!document.querySelector('main button, main a')};"
         "for(let i=0;i<50&&!ready();i++)await new Promise(r=>setTimeout(r,200));"
         "await new Promise(r=>setTimeout(r,500));"
         "window.addEventListener('homebase:blood-go',e=>{"
         "e.stopImmediatePropagation();e.preventDefault();window.bloodMenu=e.detail},{capture:true,once:true});"
         "return ready()"
         arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld
          completionHandler:^(id loaded, NSError *error) {
        if (current != round) return;
        HBWindow *window = (HBWindow *)web.window;
        CGFloat height = NSHeight(web.bounds);
        BOOL chrome = window.titleVisibility == NSWindowTitleHidden && window.titlebarAppearsTransparent
            && (window.styleMask & NSWindowStyleMaskFullSizeContentView)
            && [window isDragPoint:NSMakePoint(120, height - 14)]
            && ![window isDragPoint:NSMakePoint(30, height - 14)]
            && ![window isDragPoint:NSMakePoint(120, height - 55)];
        for (NSInteger button = NSWindowCloseButton; button <= NSWindowZoomButton; ++button) {
            NSButton *control = [window standardWindowButton:button];
            chrome = chrome && control && !control.hidden;
        }
        BOOL ok = chrome && !error && [loaded boolValue] && [web.URL.host isEqualToString:@"homebase.dashboard-exit.com"]
            && zoom && web.pageZoom == 1 && web.window.visible;
        NSLog(@"Homebase Blood smoke: %@; host=%@ zoom=%d chrome=%d page=%d visible=%d error=%@", ok ? @"OK" : @"FAILED", web.URL.host, zoom, chrome, [loaded boolValue], web.window.visible, error.localizedDescription);
        if (!ok) exit(1);
        NSMenu *go = [NSApp.mainMenu itemWithTitle:T(@"blood.ga")].submenu;
        [go performActionForItemAtIndex:[go indexOfItemWithTitle:T(@"focus.titel")]];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            [web evaluateJavaScript:@"window.bloodMenu" completionHandler:^(id path, NSError *failed) {
                BOOL done = [path isEqual:@"/focus"] && self.tray.button.image.size.width == 18 && self.tray.menu.numberOfItems > 5;
                NSLog(@"Homebase Blood menu: %@; path=%@ icon=%.0f items=%ld error=%@", done ? @"OK" : @"FAILED", path, self.tray.button.image.size.width, (long)self.tray.menu.numberOfItems, failed.localizedDescription);
                exit(done ? 0 : 1);
            }];
        });
    }];
}
@end
