#import <UserNotifications/UserNotifications.h>
#import <WebKit/WebKit.h>

#define HBHost @"homebase.dashboard-exit.com"
#define HBHome @"https://homebase.dashboard-exit.com"
#define T(key) NSLocalizedString(key, nil)

// Downloads a signed release in the background and swaps the app bundle when
// it quits. All methods and the callback run on the main thread.
@interface HBUpdater : NSObject
@property(nonatomic, copy) void (^changed)(NSDictionary *state);
@property(nonatomic, readonly) NSDictionary *state;
- (void)check:(void (^)(NSDictionary *state))done;
- (BOOL)ready;
- (BOOL)swap;
- (void)relaunchAfterExit;
@end

// One-time loopback listener for signing in with the normal browser (RFC 8252).
@interface HBLogin : NSObject
- (int)listenForState:(NSString *)state code:(void (^)(NSString *code, void (^reply)(BOOL ok)))found;
- (void)stop;
@end
