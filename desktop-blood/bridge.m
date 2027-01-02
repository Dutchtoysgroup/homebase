// Cocoa protocols deliver Objective-C blocks. The Blood entry point owns the
// application, menus, window and web view, and decides how to route links.
#import <WebKit/WebKit.h>

extern int32_t hb_destination(const char *, const char *, int64_t);
extern double hb_zoom(double, int64_t);

// Only the empty space next to the traffic lights is draggable. WKWebView
// doesn't implement Electron's -webkit-app-region. Keep the system buttons,
// sidebar resizer, links and text selection under their original hit testing.
@interface HBWindow : NSWindow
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
    if (event.type == NSEventTypeLeftMouseDown && !self.attachedSheet &&
        [self isDragPoint:event.locationInWindow]) {
        if (event.clickCount == 2) [self performZoom:nil];
        else [self performWindowDragWithEvent:event];
        return;
    }
    [super sendEvent:event];
}
@end

@interface HBDelegate : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate>
@property(nonatomic, assign) WKWebView *webView;
@property(nonatomic) NSUInteger menuRequest;
@end

@implementation HBDelegate

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }

// Keep the editor, caches and JavaScript runtime alive when a menu command
// can use the workspace router. A login page or older server still works.
- (void)navigate:(NSMenuItem *)sender {
    NSURLRequest *request = sender.representedObject;
    WKWebView *web = self.webView;
    NSUInteger generation = ++_menuRequest;
    if (![web.URL.host isEqualToString:@"homebase.dashboard-exit.com"]) {
        [web loadRequest:request];
        return;
    }
    [web callAsyncJavaScript:
        @"return location.origin === 'https://homebase.dashboard-exit.com' && "
         "!window.dispatchEvent(new CustomEvent('homebase:blood-go',{detail:path,cancelable:true}))"
        arguments:@{@"path":request.URL.path} inFrame:nil inContentWorld:WKContentWorld.pageWorld
        completionHandler:^(id handled, NSError *error) {
            if (generation != self.menuRequest) return;
            if (getenv("HOMEBASE_SMOKE")) {
                BOOL ok = !error && [handled boolValue];
                NSLog(@"Homebase Blood menu: %@", ok ? @"OK" : @"FAILED");
                exit(ok ? 0 : 1);
            }
            if (error || ![handled boolValue]) [web loadRequest:request];
        }];
}
- (void)changeZoom:(NSMenuItem *)sender { self.webView.pageZoom = hb_zoom(self.webView.pageZoom, sender.tag); }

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
    if (route == 2 && action.navigationType == WKNavigationTypeLinkActivated)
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
    [panel beginSheetModalForWindow:self.webView.window completionHandler:^(NSModalResponse result) {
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

- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code == NSURLErrorCancelled || ([error.domain isEqualToString:@"WebKitErrorDomain"] && error.code == 102)) return;
    if (getenv("HOMEBASE_SMOKE")) { NSLog(@"WebKit error %ld", (long)error.code); exit(1); }
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = NSLocalizedString(@"blood.offline", nil);
    alert.informativeText = error.localizedDescription;
    [alert addButtonWithTitle:NSLocalizedString(@"verbinding.opnieuw", nil)];
    [alert addButtonWithTitle:NSLocalizedString(@"borden.annuleren", nil)];
    [alert beginSheetModalForWindow:web.window completionHandler:^(NSModalResponse result) {
        if (result == NSAlertFirstButtonReturn) [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"https://homebase.dashboard-exit.com/mijn-werk"]]];
    }];
    [alert release];
}

- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailProvisionalNavigation:navigation withError:error];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web { [web reload]; }

// Read-only smoke test of the packaged app, including a real AppKit menu action.
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    if (!getenv("HOMEBASE_SMOKE")) return;
    NSMenu *view = [NSApp.mainMenu itemWithTitle:NSLocalizedString(@"blood.weergave", nil)].submenu;
    [view performActionForItemAtIndex:[view indexOfItemWithTitle:NSLocalizedString(@"blood.groter", nil)]];
    BOOL zoom = web.pageZoom > 1.09;
    [view performActionForItemAtIndex:[view indexOfItemWithTitle:NSLocalizedString(@"blood.normaal", nil)]];
    [web evaluateJavaScript:
        @"window.addEventListener('homebase:blood-go',e=>{"
         "e.stopImmediatePropagation();if(e.detail==='/inbox')e.preventDefault()},{capture:true,once:true});"
         "/HomebaseBlood\\/[0-9.]+ \\(darwin\\)/.test(navigator.userAgent) && !navigator.userAgent.includes('HomebaseDesktop/') && "
         "document.title.includes('Homebase') && !!document.querySelector('main button, main a')"
          completionHandler:^(id loaded, NSError *error) {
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
        NSLog(@"Homebase Blood smoke: %@; host=%@ zoom=%d", ok ? @"OK" : @"FAILED", web.URL.host, zoom);
        if (!ok) exit(1);
        NSMenu *go = [NSApp.mainMenu itemWithTitle:NSLocalizedString(@"blood.ga", nil)].submenu;
        [go performActionForItemAtIndex:[go indexOfItemWithTitle:NSLocalizedString(@"inbox.titel", nil)]];
    }];
}
@end
