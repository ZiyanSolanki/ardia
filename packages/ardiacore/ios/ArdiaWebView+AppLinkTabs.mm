#import "ArdiaWebViewInternal.h"

#import <objc/runtime.h>

using namespace ardia_web_view;

namespace {

const char kLinkTabOpenedAtKey = 0;
const char kAppLinkNoteKey = 0;
const CFTimeInterval kAppLinkPairSeconds = 0.5;
const CFTimeInterval kAppLinkNoteSeconds = 2;
const NSUInteger kAppLinkNotesKept = 4;

NSMutableArray<NSNumber *> *LinkTabOpenings() {
  static NSMutableArray<NSNumber *> *openings = [NSMutableArray array];
  return openings;
}

NSHashTable<ArdiaCoreTab *> *AppLinkTabs() {
  static NSHashTable<ArdiaCoreTab *> *tabs = [NSHashTable weakObjectsHashTable];
  return tabs;
}

NSDictionary<NSString *, id> *AppLinkNoteOf(ArdiaCoreTab *tab) {
  return objc_getAssociatedObject(tab, &kAppLinkNoteKey);
}

void ForgetAppLinkNote(ArdiaCoreTab *tab) {
  objc_setAssociatedObject(tab, &kAppLinkNoteKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [AppLinkTabs() removeObject:tab];
}

NSUInteger LinkTabsOpenedNear(CFTimeInterval at) {
  NSUInteger near = 0;
  for (NSNumber *opened in LinkTabOpenings())
    if (fabs(opened.doubleValue - at) < kAppLinkPairSeconds) near++;
  return near;
}

BOOL IsAppAddress(NSString *url) {
  if (!IsCleanAddress(url)) return NO;
  NSString *scheme = [NSURL URLWithString:url].scheme.lowercaseString;
  NSSet<NSString *> *pageSchemes = [NSSet setWithArray:@[ @"http", @"https", @"javascript", @"about", @"data", @"blob", @"file", @"filesystem" ]];
  return scheme.length > 0 && ![pageSchemes containsObject:scheme];
}

}

@implementation ArdiaWebView (AppLinkTabs)

- (void)noteAppLinkTab:(NSString *)url {
  if (!IsAppAddress(url)) return;
  const CFTimeInterval now = CACurrentMediaTime();
  [_appLinkTabs filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *link, NSDictionary *bindings) {
                  return now - [link[@"at"] doubleValue] < kAppLinkNoteSeconds;
                }]];
  if (!_appLinkTabs) _appLinkTabs = [NSMutableArray array];
  [_appLinkTabs addObject:@{@"url" : url, @"at" : @(now)}];
  if (_appLinkTabs.count > kAppLinkNotesKept) [_appLinkTabs removeObjectsInRange:NSMakeRange(0, _appLinkTabs.count - kAppLinkNotesKept)];
}

- (void)noteLinkTabOpening:(ArdiaCoreTab *)tab {
  const CFTimeInterval at = CACurrentMediaTime();
  objc_setAssociatedObject(tab, &kLinkTabOpenedAtKey, @(at), OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [LinkTabOpenings() filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSNumber *opened, NSDictionary *bindings) {
                       return at - opened.doubleValue < kAppLinkNoteSeconds;
                     }]];
  [LinkTabOpenings() addObject:@(at)];
  for (ArdiaCoreTab *marked in AppLinkTabs().allObjects)
    if (marked != tab && fabs([AppLinkNoteOf(marked)[@"at"] doubleValue] - at) < kAppLinkPairSeconds) ForgetAppLinkNote(marked);
}

- (BOOL)markAppLinkTab:(ArdiaCoreTab *)tab urls:(NSArray<NSString *> *)urls {
  const CFTimeInterval openedAt = [objc_getAssociatedObject(tab, &kLinkTabOpenedAtKey) doubleValue];
  for (NSUInteger i = 0; i < _appLinkTabs.count; i++) {
    NSDictionary<NSString *, id> *note = _appLinkTabs[i];
    if (fabs([note[@"at"] doubleValue] - openedAt) >= kAppLinkPairSeconds || ![urls containsObject:note[@"url"]]) continue;
    [_appLinkTabs removeObjectAtIndex:i];
    if (LinkTabsOpenedNear([note[@"at"] doubleValue]) == 1) {
      objc_setAssociatedObject(tab, &kAppLinkNoteKey, note, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
      [AppLinkTabs() addObject:tab];
    }
    return YES;
  }
  return NO;
}

- (BOOL)appLinkTabClosesOnCancel {
  ArdiaCoreTab *tab = _tab;
  NSDictionary<NSString *, id> *note = tab ? AppLinkNoteOf(tab) : nil;
  if (!note || tab.closed || !tab.committedInitial || tab.canGoBack) return NO;
  NSString *url = tab.url;
  return !url.length || [url isEqualToString:@"about:blank"] || [url isEqualToString:note[@"url"]];
}

@end
