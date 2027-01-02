// Updates come from the same GitHub release as the web app. HTTPS and a digest
// guard the download; the Developer ID signature decides if it may be used.
#import "bridge.h"
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>

static NSString *const requirementText = @"anchor apple generic and identifier \"com.dutchtoysgroup.homebase.blood\" "
    "and certificate leaf[subject.OU] = \"VAM683M962\"";

static BOOL trusted(NSURL *app) {
    SecStaticCodeRef code = NULL;
    SecRequirementRef requirement = NULL;
    BOOL ok = SecStaticCodeCreateWithPath((CFURLRef)app, kSecCSDefaultFlags, &code) == errSecSuccess
        && SecRequirementCreateWithString((CFStringRef)requirementText, kSecCSDefaultFlags, &requirement) == errSecSuccess
        && SecStaticCodeCheckValidity(code, kSecCSStrictValidate | kSecCSCheckAllArchitectures | kSecCSCheckNestedCode,
                                      requirement) == errSecSuccess;
    if (code) CFRelease(code);
    if (requirement) CFRelease(requirement);
    return ok;
}

static NSString *currentVersion(void) {
    return [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
}

static BOOL newer(NSString *a, NSString *b) { return [a compare:b options:NSNumericSearch] == NSOrderedDescending; }

static NSString *bundleVersion(NSURL *app) {
    NSURL *file = [app URLByAppendingPathComponent:@"Contents/Info.plist"];
    id value = [NSDictionary dictionaryWithContentsOfURL:file error:nil][@"CFBundleShortVersionString"];
    return [value isKindOfClass:NSString.class] ? value : @"";
}

static NSString *digest(NSURL *file) {
    NSData *data = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:nil];
    if (!data) return nil;
    unsigned char hash[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, hash);
    NSMutableString *text = [NSMutableString string];
    for (size_t i = 0; i < sizeof hash; ++i) [text appendFormat:@"%02x", hash[i]];
    return text;
}

static BOOL matches(NSString *text, NSString *pattern) {
    return [text isKindOfClass:NSString.class] && [text rangeOfString:pattern options:NSRegularExpressionSearch].length > 0;
}

// The override helps test a signed build locally. It cannot bypass the signature.
static NSString *releases(void) {
    const char *test = getenv("HOMEBASE_UPDATE_BASE");
    return test ? @(test) : @"https://github.com/Dutchtoysgroup/homebase/releases";
}

@interface HBUpdater () <NSURLSessionDownloadDelegate>
@property(nonatomic, retain) NSDictionary *state;
@property(nonatomic, retain) NSURLSession *session;
@property(nonatomic, retain) NSURL *staged;
@property(nonatomic, copy) NSString *version;
@property(nonatomic, copy) NSString *sha256;
@end

@implementation HBUpdater

- (instancetype)init {
    if ((self = [super init])) {
        self.state = @{@"status":@"idle"};
        NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        config.timeoutIntervalForRequest = 30;
        self.session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:NSOperationQueue.mainQueue];
    }
    return self;
}

- (void)set:(NSString *)status extra:(NSDictionary *)extra {
    NSMutableDictionary *next = [NSMutableDictionary dictionaryWithObject:status forKey:@"status"];
    [next addEntriesFromDictionary:extra ?: @{}];
    self.state = next;
    if (self.changed) self.changed(next);
}

- (void)fail:(NSString *)message { [self set:@"error" extra:@{@"message":message ?: @""}]; }

- (BOOL)ready { return [self.state[@"status"] isEqual:@"ready"] && self.staged; }

- (NSURL *)folder {
    NSURL *caches = [NSFileManager.defaultManager URLForDirectory:NSCachesDirectory inDomain:NSUserDomainMask
                                                appropriateForURL:nil create:YES error:nil];
    return [[caches URLByAppendingPathComponent:NSBundle.mainBundle.bundleIdentifier] URLByAppendingPathComponent:@"update"];
}

- (void)check:(void (^)(NSDictionary *))done {
    done = [[done copy] autorelease];
    NSString *status = self.state[@"status"];
    if ([self ready] || [status isEqual:@"checking"] || [status isEqual:@"downloading"]) {
        if (done) done(self.state);
        return;
    }
    [self set:@"checking" extra:nil];
    NSURL *feed = [NSURL URLWithString:[releases() stringByAppendingString:@"/latest/download/Homebase-Blood.json"]];
    [[self.session dataTaskWithURL:feed completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
        id json = !error && http.statusCode == 200 && data.length < 65536
            ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        NSString *version = [json isKindOfClass:NSDictionary.class] ? json[@"version"] : nil;
        id mac = version ? json[@"mac"] : nil;
        NSString *sha = [mac isKindOfClass:NSDictionary.class] ? mac[@"sha256"] : nil;
        if (!matches(version, @"^[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}$") || !matches(sha, @"^[0-9a-f]{64}$")) {
            [self fail:error ? error.localizedDescription : [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode]];
        } else if (!newer(version, currentVersion())) {
            [self set:@"none" extra:@{@"version":currentVersion()}];
        } else {
            [self download:version sha256:sha];
        }
        if (done) done(self.state);
    }] resume];
}

- (void)download:(NSString *)version sha256:(NSString *)sha {
    NSURL *app = NSBundle.mainBundle.bundleURL;
    BOOL movable = ![app.path containsString:@"/AppTranslocation/"] && ![app.path hasPrefix:@"/Volumes/"]
        && [NSFileManager.defaultManager isWritableFileAtPath:app.path.stringByDeletingLastPathComponent];
    if (!movable || !trusted(app)) {
        [self fail:T(@"blood.verplaats")];
        return;
    }
    self.version = version;
    self.sha256 = sha;
    [self set:@"downloading" extra:@{@"version":version, @"percent":@0}];
    NSString *path = [NSString stringWithFormat:@"%@/download/v%@/Homebase-Blood-macOS-arm64.zip", releases(), version];
    [[self.session downloadTaskWithURL:[NSURL URLWithString:path]] resume];
}

- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)task didWriteData:(int64_t)bytes
    totalBytesWritten:(int64_t)written totalBytesExpectedToWrite:(int64_t)total {
    NSInteger percent = total > 0 ? (NSInteger)(written * 100 / total) : 0;
    if (percent == [self.state[@"percent"] integerValue]) return;
    [self set:@"downloading" extra:@{@"version":self.version, @"percent":@(percent)}];
}

- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)task didFinishDownloadingToURL:(NSURL *)file {
    // The temporary file disappears when this method returns. It is under 1 MB.
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *folder = [self folder];
    [files removeItemAtURL:folder error:nil];
    [files createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:nil];
    NSURL *zip = [folder URLByAppendingPathComponent:@"app.zip"];
    if (((NSHTTPURLResponse *)task.response).statusCode != 200 || ![files moveItemAtURL:file toURL:zip error:nil]
        || ![digest(zip) isEqual:self.sha256]) {
        [self fail:@"sha256"];
        return;
    }
    NSTask *unzip = [[[NSTask alloc] init] autorelease];
    unzip.executableURL = [NSURL fileURLWithPath:@"/usr/bin/ditto"];
    unzip.arguments = @[@"-x", @"-k", zip.path, folder.path];
    unzip.terminationHandler = ^(NSTask *finished) {
        NSURL *app = [folder URLByAppendingPathComponent:@"Homebase Blood.app"];
        BOOL ok = finished.terminationStatus == 0 && trusted(app);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!ok || ![bundleVersion(app) isEqual:self.version]) return [self fail:@"codesign"];
            self.staged = app;
            [self set:@"ready" extra:@{@"version":self.version}];
        });
    };
    if (![unzip launchAndReturnError:nil]) [self fail:@"ditto"];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    if (error && [self.state[@"status"] isEqual:@"downloading"]) [self fail:error.localizedDescription];
}

// Verify the private copy again: the cache folder is writable by other apps of
// this user. The running process keeps its open files after the swap.
- (BOOL)swap {
    if (![self ready]) return NO;
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *app = NSBundle.mainBundle.bundleURL;
    NSURL *temporary = [files URLForDirectory:NSItemReplacementDirectory inDomain:NSUserDomainMask
                            appropriateForURL:app create:YES error:nil];
    NSURL *copy = [temporary URLByAppendingPathComponent:@"Homebase Blood.app"];
    NSError *error = nil;
    BOOL ok = temporary && [files copyItemAtURL:self.staged toURL:copy error:&error] && trusted(copy)
        && newer(bundleVersion(copy), currentVersion())
        && [files replaceItemAtURL:app withItemAtURL:copy backupItemName:nil
                           options:NSFileManagerItemReplacementUsingNewMetadataOnly resultingItemURL:nil error:&error];
    if (temporary) [files removeItemAtURL:temporary error:nil];
    if (!ok) {
        NSLog(@"Homebase Blood update: %@", error);
        [self fail:error.localizedDescription ?: @"swap"];
        return NO;
    }
    [files removeItemAtURL:[self folder] error:nil];
    self.staged = nil;
    return YES;
}

- (void)relaunchAfterExit {
    NSTask *task = [[[NSTask alloc] init] autorelease];
    task.executableURL = [NSURL fileURLWithPath:@"/bin/sh"];
    task.arguments = @[@"-c", @"while kill -0 \"$1\" 2>/dev/null; do sleep 0.1; done; exec /usr/bin/open \"$2\"", @"sh",
                       [NSString stringWithFormat:@"%d", getpid()], NSBundle.mainBundle.bundlePath];
    [task launchAndReturnError:nil];
}
@end
