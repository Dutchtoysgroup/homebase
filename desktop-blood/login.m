// The browser returns a one-time code to 127.0.0.1. Without the PKCE verifier
// in the app window it is useless. Same protocol as desktop/src/browser-login.ts.
#import "bridge.h"
#import <arpa/inet.h>
#import <sys/socket.h>

static void respond(int client, NSString *status, NSString *location) {
    NSString *text = [NSString stringWithFormat:@"HTTP/1.1 %@\r\n%@Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n"
        "Content-Length: 0\r\nConnection: close\r\n\r\n", status,
        location ? [NSString stringWithFormat:@"Location: " HBHome @"/desktop/login/klaar%@\r\n", location] : @""];
    NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
    send(client, data.bytes, data.length, 0);
    close(client);
}

static NSString *readRequest(int client) {
    struct timeval limit = {5, 0};
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
    int on = 1;
    setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
    NSMutableData *data = [NSMutableData data];
    char buffer[4096];
    NSData *end = [NSData dataWithBytes:"\r\n\r\n" length:4];
    while (data.length < 32768 && [data rangeOfData:end options:0 range:NSMakeRange(0, data.length)].location == NSNotFound) {
        ssize_t count = recv(client, buffer, sizeof buffer, 0);
        if (count <= 0) return nil;
        [data appendBytes:buffer length:(NSUInteger)count];
    }
    return [[[NSString alloc] initWithData:data encoding:NSISOLatin1StringEncoding] autorelease];
}

@implementation HBLogin {
    dispatch_source_t _source;
}

- (void)stop {
    if (!_source) return;
    dispatch_source_cancel(_source);
    dispatch_release(_source);
    _source = NULL;
}

- (int)listenForState:(NSString *)state code:(void (^)(NSString *, void (^)(BOOL)))found {
    [self stop];
    int server = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in address = {.sin_len = sizeof address, .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    socklen_t size = sizeof address;
    if (server < 0 || bind(server, (struct sockaddr *)&address, size) || listen(server, 8)
        || getsockname(server, (struct sockaddr *)&address, &size)) {
        if (server >= 0) close(server);
        return 0;
    }
    int port = ntohs(address.sin_port);
    NSString *host = [NSString stringWithFormat:@"\r\nhost: 127.0.0.1:%d\r\n", port];
    dispatch_queue_t queue = dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0);
    dispatch_source_t source = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)server, 0, queue);
    _source = source;
    dispatch_source_set_cancel_handler(source, ^{ close(server); });
    dispatch_source_set_event_handler(source, ^{
        int client = accept(server, NULL, NULL);
        if (client < 0) return;
        @autoreleasepool {
            NSString *request = readRequest(client);
            NSArray *line = [[request componentsSeparatedByString:@"\r\n"].firstObject componentsSeparatedByString:@" "];
            NSURLComponents *url = line.count == 3 && [line[0] isEqual:@"GET"] ? [NSURLComponents componentsWithString:line[1]] : nil;
            // Reject other host names as well: a website could point its own domain at 127.0.0.1.
            if (![url.path isEqual:@"/homebase-login"] || ![request.lowercaseString containsString:host]) {
                respond(client, @"404 Not Found", nil);
                return;
            }
            NSString *code = nil, *received = nil;
            for (NSURLQueryItem *item in url.queryItems) {
                if ([item.name isEqual:@"code"]) code = item.value;
                if ([item.name isEqual:@"state"]) received = item.value;
            }
            if (!code.length || code.length > 200 || ![received isEqual:state]) {
                respond(client, @"303 See Other", @"?fout=state");
                return;
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                if (_source != source) return respond(client, @"303 See Other", @"?fout=state");
                [self stop];
                found(code, ^(BOOL ok) { respond(client, @"303 See Other", ok ? @"" : @"?fout=app"); });
            });
        }
    });
    dispatch_resume(source);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 10 * 60 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (_source == source) [self stop];
    });
    return port;
}
@end
