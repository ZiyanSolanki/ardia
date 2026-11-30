pub const JUST_NOW_SECONDS: f64 = 1.0;
pub const COMMAND_WATCH_SECONDS: f64 = 0.03;
pub const RETURN_CHECK_SECONDS: f64 = 1.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Leaving {
    pub resigned_at: Option<f64>,
    pub gave_focus_back_at: Option<f64>,
    pub command_held_since_leaving: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Scene {
    pub background: bool,
    pub active: bool,
    pub command_down: bool,
    pub modal: bool,
    pub key_is_pip_or_elsewhere: bool,
    pub pip_on_this_space: bool,
}

impl Scene {
    pub fn pip_took_the_key(&self) -> bool {
        !self.background
            && self.active
            && !self.modal
            && self.key_is_pip_or_elsewhere
            && self.pip_on_this_space
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HandBack {
    No,
    Give { again: bool },
}

impl Leaving {
    pub fn resigned(&mut self, now: f64) {
        self.resigned_at = Some(now);
        self.command_held_since_leaving = false;
    }

    pub fn watching_command(&self, now: f64) -> bool {
        self.resigned_at
            .is_some_and(|at| now - at < JUST_NOW_SECONDS)
    }

    pub fn hand_back(&mut self, now: f64, scene: &Scene, app_to_go_back_to: bool) -> HandBack {
        let just_left = self.watching_command(now);
        if !scene.pip_took_the_key()
            || !just_left
            || self.command_held_since_leaving
            || scene.command_down
            || !app_to_go_back_to
        {
            return HandBack::No;
        }
        let again = self
            .gave_focus_back_at
            .is_some_and(|at| now - at < 2.0 * JUST_NOW_SECONDS);
        self.gave_focus_back_at = Some(now);
        HandBack::Give { again }
    }
}

pub fn note_hand_back(again: bool, consent: Option<&ardia_telemetry::Consent>) {
    log::info!("an activation over the Picture in Picture handed focus back (again: {again})");
    ardia_telemetry::counts::add_for(consent, "pip_activation_hand_backs", 1);
    if again {
        ardia_telemetry::counts::add_for(consent, "pip_activation_hand_back_repeats", 1);
    }
}

pub fn note_return(success: bool, consent: Option<&ardia_telemetry::Consent>) {
    log::info!("focus went past the Picture in Picture to a browser window (success: {success})");
    ardia_telemetry::counts::add_for(consent, "pip_activation_returns", 1);
    if !success {
        ardia_telemetry::counts::add_for(consent, "pip_activation_return_failures", 1);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BrowserShown {
    pub on_active_space: bool,
    pub last_key: bool,
}

pub fn browser_to_focus(front_to_back: &[BrowserShown]) -> Option<usize> {
    front_to_back
        .iter()
        .position(|b| b.on_active_space)
        .or_else(|| front_to_back.iter().position(|b| b.last_key))
        .or_else(|| (!front_to_back.is_empty()).then_some(0))
}

pub fn install(coordinator: &std::sync::Arc<crate::coordinator::AppCoordinator>) {
    #[cfg(target_os = "macos")]
    mac::install(coordinator);
    #[cfg(not(target_os = "macos"))]
    let _ = coordinator;
}

#[cfg(target_os = "macos")]
mod mac {
    use std::cell::{Cell, RefCell};
    use std::ffi::c_void;
    use std::ptr::NonNull;
    use std::sync::{Arc, Weak as ArcWeak};

    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send, sel};
    use objc2_foundation::NSString;

    use super::*;
    use crate::coordinator::AppCoordinator;

    const COMMAND_FLAG: usize = 1 << 20;

    unsafe extern "C" {
        fn ardia_pip_is_video_window(window: *mut c_void) -> bool;
        fn ardia_pip_consume_activation() -> bool;
    }

    fn main_async(work: impl FnOnce() + 'static) {
        crate::counted::main_queue::soon_on_main(crate::counted::token(), work);
    }

    fn main_after(seconds: f64, work: impl FnOnce() + 'static) {
        crate::counted::main_queue::later_on_main(
            crate::counted::token(),
            std::time::Duration::from_secs_f64(seconds),
            work,
        );
    }

    #[derive(Default)]
    struct Watch {
        coordinator: Option<ArcWeak<AppCoordinator>>,
        background: bool,
        leaving: Leaving,
        app_left_for: Option<Retained<AnyObject>>,
        command_watch: u64,
        last_key_browser: Option<objc2::rc::Weak<AnyObject>>,
    }

    thread_local! {
        static WATCH: RefCell<Watch> = RefCell::new(Watch::default());
        static INSTALLED: Cell<bool> = const { Cell::new(false) };
    }

    fn with<T>(body: impl FnOnce(&mut Watch) -> T) -> T {
        WATCH.with(|watch| body(&mut watch.borrow_mut()))
    }

    fn uptime() -> f64 {
        let info: Option<Retained<AnyObject>> =
            unsafe { msg_send![class!(NSProcessInfo), processInfo] };
        info.map_or(0.0, |info| unsafe { msg_send![&*info, systemUptime] })
    }

    fn app() -> *mut AnyObject {
        unsafe { msg_send![class!(NSApplication), sharedApplication] }
    }

    fn command_down() -> bool {
        let flags: usize = unsafe { msg_send![class!(NSEvent), modifierFlags] };
        flags & COMMAND_FLAG != 0
    }

    fn is_pip(window: &AnyObject) -> bool {
        unsafe { ardia_pip_is_video_window(window as *const AnyObject as *mut c_void) }
    }

    fn visible(window: &AnyObject) -> bool {
        unsafe { msg_send![window, isVisible] }
    }

    fn on_active_space(window: &AnyObject) -> bool {
        unsafe { msg_send![window, isOnActiveSpace] }
    }

    fn ordered_windows() -> Vec<Retained<AnyObject>> {
        let app = app();
        if app.is_null() {
            return Vec::new();
        }
        let ordered: Option<Retained<AnyObject>> = unsafe { msg_send![app, orderedWindows] };
        let Some(ordered) = ordered else {
            return Vec::new();
        };
        let count: usize = unsafe { msg_send![&*ordered, count] };
        (0..count)
            .filter_map(|index| unsafe { msg_send![&*ordered, objectAtIndex: index] })
            .collect()
    }

    fn scene(background: bool) -> Scene {
        let app = app();
        if app.is_null() {
            return Scene {
                background,
                active: false,
                command_down: false,
                modal: false,
                key_is_pip_or_elsewhere: false,
                pip_on_this_space: false,
            };
        }
        let active: bool = unsafe { msg_send![app, isActive] };
        let modal: Option<Retained<AnyObject>> = unsafe { msg_send![app, modalWindow] };
        let key: Option<Retained<AnyObject>> = unsafe { msg_send![app, keyWindow] };
        let key_is_pip_or_elsewhere = key.is_none_or(|key| is_pip(&key) || !on_active_space(&key));
        let pip_on_this_space = ordered_windows()
            .iter()
            .any(|w| visible(w) && on_active_space(w) && is_pip(w));
        Scene {
            background,
            active,
            command_down: command_down(),
            modal: modal.is_some(),
            key_is_pip_or_elsewhere,
            pip_on_this_space,
        }
    }

    pub fn install(coordinator: &Arc<AppCoordinator>) {
        if objc2::MainThreadMarker::new().is_none() {
            return;
        }
        let background = coordinator.config().background;
        with(|w| {
            w.coordinator = Some(Arc::downgrade(coordinator));
            w.background = background;
        });
        if INSTALLED.replace(true) {
            return;
        }
        observe_app("NSApplicationDidResignActiveNotification", resigned_active);
        observe_app("NSApplicationDidBecomeActiveNotification", became_active);
        observe_workspace_activations();
        observe_keys();
    }

    fn observe_keys() {
        unsafe {
            let center: Option<Retained<AnyObject>> =
                msg_send![class!(NSNotificationCenter), defaultCenter];
            let Some(center) = center else {
                return;
            };
            let block = RcBlock::new(|note: NonNull<AnyObject>| {
                let window: Option<Retained<AnyObject>> = msg_send![note.as_ref(), object];
                let Some(window) = window else {
                    return;
                };
                let coordinator = with(|w| w.coordinator.as_ref().and_then(ArcWeak::upgrade));
                let main_browser = coordinator.is_some_and(|coordinator| {
                    coordinator
                        .window_of_native(Retained::as_ptr(&window) as usize)
                        .is_some_and(|id| {
                            coordinator
                                .store()
                                .snapshot()
                                .window(id.as_str())
                                .is_some_and(|w| w.kind.shows_sidebar())
                        })
                });
                if main_browser {
                    with(|w| w.last_key_browser = Some(objc2::rc::Weak::from_retained(&window)));
                }
            });
            let name = NSString::from_str("NSWindowDidBecomeKeyNotification");
            let nothing: *const AnyObject = std::ptr::null();
            let observer: Option<Retained<AnyObject>> = msg_send![
                &*center,
                addObserverForName: &*name,
                object: nothing,
                queue: nothing,
                usingBlock: &*block
            ];
            std::mem::forget(observer);
        }
    }

    fn observe_app(name: &str, handler: fn()) {
        unsafe {
            let center: Option<Retained<AnyObject>> =
                msg_send![class!(NSNotificationCenter), defaultCenter];
            let Some(center) = center else {
                return;
            };
            let block = RcBlock::new(move |_: NonNull<AnyObject>| handler());
            let name = NSString::from_str(name);
            let nothing: *const AnyObject = std::ptr::null();
            let observer: Option<Retained<AnyObject>> = msg_send![
                &*center,
                addObserverForName: &*name,
                object: nothing,
                queue: nothing,
                usingBlock: &*block
            ];
            std::mem::forget(observer);
        }
    }

    fn observe_workspace_activations() {
        unsafe {
            let workspace: Option<Retained<AnyObject>> =
                msg_send![class!(NSWorkspace), sharedWorkspace];
            let Some(workspace) = workspace else {
                return;
            };
            let center: Option<Retained<AnyObject>> = msg_send![&*workspace, notificationCenter];
            let Some(center) = center else {
                return;
            };
            let block = RcBlock::new(|note: NonNull<AnyObject>| {
                let info: Option<Retained<AnyObject>> = msg_send![note.as_ref(), userInfo];
                let key = NSString::from_str("NSWorkspaceApplicationKey");
                let app: Option<Retained<AnyObject>> =
                    info.and_then(|info| msg_send![&*info, objectForKey: &*key]);
                let current: Option<Retained<AnyObject>> =
                    msg_send![class!(NSRunningApplication), currentApplication];
                if let Some(app) = app
                    && !current.is_some_and(|current| msg_send![&*app, isEqual: &*current])
                {
                    with(|w| w.app_left_for = Some(app));
                }
            });
            let name = NSString::from_str("NSWorkspaceDidActivateApplicationNotification");
            let nothing: *const AnyObject = std::ptr::null();
            let observer: Option<Retained<AnyObject>> = msg_send![
                &*center,
                addObserverForName: &*name,
                object: nothing,
                queue: nothing,
                usingBlock: &*block
            ];
            std::mem::forget(observer);
        }
    }

    fn resigned_active() {
        let generation = with(|w| {
            w.leaving.resigned(uptime());
            w.command_watch += 1;
            w.command_watch
        });
        main_after(COMMAND_WATCH_SECONDS, move || watch_command(generation));
    }

    fn watch_command(generation: u64) {
        let watching =
            with(|w| w.command_watch == generation && w.leaving.watching_command(uptime()));
        if !watching {
            return;
        }
        if command_down() {
            with(|w| w.leaving.command_held_since_leaving = true);
        }
        main_after(COMMAND_WATCH_SECONDS, move || watch_command(generation));
    }

    fn became_active() {
        if unsafe { ardia_pip_consume_activation() } {
            return;
        }
        main_async(|| {
            if !gives_focus_back() {
                focus_browser_past_pip();
            }
        });
    }

    fn gives_focus_back() -> bool {
        let background = with(|w| w.background);
        let scene = scene(background);
        let app = with(|w| w.app_left_for.clone());
        let usable = app.as_ref().is_some_and(|app| {
            let gone: bool = unsafe { msg_send![&**app, isTerminated] };
            !gone
        });
        let consent = crate::counted::token();
        let decision = with(|w| w.leaving.hand_back(uptime(), &scene, usable));
        let HandBack::Give { again } = decision else {
            return false;
        };
        if !again
            && let Some(app) = app
            && !activate(&app)
        {
            log::info!("the app left for didn't take the activation back");
            return false;
        }
        note_hand_back(again, consent.as_ref());
        true
    }

    fn activate(app: &AnyObject) -> bool {
        let current: Option<Retained<AnyObject>> =
            unsafe { msg_send![class!(NSRunningApplication), currentApplication] };
        let cooperative = current.as_ref().is_some_and(|current| unsafe {
            msg_send![&**current, respondsToSelector: sel!(activateFromApplication:options:)]
        });
        unsafe {
            if cooperative && let Some(current) = current {
                msg_send![app, activateFromApplication: &*current, options: 0usize]
            } else {
                msg_send![app, activateWithOptions: 0usize]
            }
        }
    }

    fn focus_browser_past_pip() {
        let (background, coordinator) = with(|w| {
            (
                w.background,
                w.coordinator.as_ref().and_then(ArcWeak::upgrade),
            )
        });
        if !scene(background).pip_took_the_key() {
            return;
        }
        let Some(coordinator) = coordinator else {
            return;
        };
        let last_key = with(|w| w.last_key_browser.as_ref().and_then(objc2::rc::Weak::load))
            .map(|window| Retained::as_ptr(&window) as usize);
        let browsers: Vec<Retained<AnyObject>> = ordered_windows()
            .into_iter()
            .filter(|w| {
                let mini: bool = unsafe { msg_send![&**w, isMiniaturized] };
                visible(w)
                    && !mini
                    && coordinator
                        .window_of_native(Retained::as_ptr(w) as usize)
                        .is_some_and(|id| browser_kind(&coordinator, &id))
            })
            .collect();
        let shown: Vec<BrowserShown> = browsers
            .iter()
            .map(|w| BrowserShown {
                on_active_space: on_active_space(w),
                last_key: last_key == Some(Retained::as_ptr(w) as usize),
            })
            .collect();
        let Some(picked) = browser_to_focus(&shown) else {
            return;
        };
        let browser = browsers[picked].clone();
        let consent = crate::counted::token();
        let nothing: *const AnyObject = std::ptr::null();
        let _: () = unsafe { msg_send![&*browser, makeKeyAndOrderFront: nothing] };
        let browser = objc2::rc::Weak::from_retained(&browser);
        main_after(RETURN_CHECK_SECONDS, move || {
            let app = app();
            let active = !app.is_null() && unsafe { msg_send![app, isActive] };
            let Some(browser) = browser.load() else {
                return;
            };
            if !active {
                return;
            }
            let key: bool = unsafe { msg_send![&*browser, isKeyWindow] };
            note_return(on_active_space(&browser) && key, consent.as_ref());
        });
    }

    fn browser_kind(coordinator: &AppCoordinator, window: &ardia_state::WindowId) -> bool {
        coordinator
            .store()
            .snapshot()
            .window(window.as_str())
            .is_some_and(|w| w.kind.has_tabs())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pip_scene() -> Scene {
        Scene {
            background: false,
            active: true,
            command_down: false,
            modal: false,
            key_is_pip_or_elsewhere: true,
            pip_on_this_space: true,
        }
    }

    fn left_at(at: f64) -> Leaving {
        let mut leaving = Leaving::default();
        leaving.resigned(at);
        leaving
    }

    #[test]
    fn an_activation_just_after_leaving_with_the_pip_in_front_gives_focus_back() {
        let mut leaving = left_at(10.0);
        assert_eq!(
            leaving.hand_back(10.4, &pip_scene(), true),
            HandBack::Give { again: false }
        );
    }

    #[test]
    fn a_second_hand_back_within_two_seconds_is_not_repeated() {
        let mut leaving = left_at(10.0);
        leaving.hand_back(10.2, &pip_scene(), true);
        leaving.resigned(10.5);
        assert_eq!(
            leaving.hand_back(11.0, &pip_scene(), true),
            HandBack::Give { again: true }
        );
        leaving.resigned(14.0);
        assert_eq!(
            leaving.hand_back(14.1, &pip_scene(), true),
            HandBack::Give { again: false }
        );
    }

    #[test]
    fn coming_back_later_than_a_second_is_the_users_choice() {
        let mut leaving = left_at(10.0);
        assert_eq!(leaving.hand_back(11.0, &pip_scene(), true), HandBack::No);
        assert_eq!(
            Leaving::default().hand_back(1.0, &pip_scene(), true),
            HandBack::No
        );
    }

    #[test]
    fn command_tab_back_is_the_users_choice() {
        let mut leaving = left_at(10.0);
        leaving.command_held_since_leaving = true;
        assert_eq!(leaving.hand_back(10.2, &pip_scene(), true), HandBack::No);
        let mut leaving = left_at(10.0);
        let held = Scene {
            command_down: true,
            ..pip_scene()
        };
        assert_eq!(leaving.hand_back(10.2, &held, true), HandBack::No);
        leaving.resigned(20.0);
        assert!(
            !leaving.command_held_since_leaving,
            "watched afresh each time Ardia is left"
        );
    }

    #[test]
    fn a_click_into_a_browser_window_or_a_dialog_keeps_focus() {
        for scene in [
            Scene {
                key_is_pip_or_elsewhere: false,
                ..pip_scene()
            },
            Scene {
                modal: true,
                ..pip_scene()
            },
            Scene {
                pip_on_this_space: false,
                ..pip_scene()
            },
            Scene {
                active: false,
                ..pip_scene()
            },
            Scene {
                background: true,
                ..pip_scene()
            },
        ] {
            assert_eq!(
                left_at(10.0).hand_back(10.1, &scene, true),
                HandBack::No,
                "{scene:?}"
            );
        }
    }

    #[test]
    fn with_no_app_to_go_back_to_ardia_keeps_the_activation() {
        assert_eq!(
            left_at(10.0).hand_back(10.1, &pip_scene(), false),
            HandBack::No
        );
    }

    #[test]
    fn a_browser_on_this_space_is_focused_before_the_last_key_one_and_then_the_front_one() {
        let here = BrowserShown {
            on_active_space: true,
            last_key: false,
        };
        let last = BrowserShown {
            on_active_space: false,
            last_key: true,
        };
        let other = BrowserShown {
            on_active_space: false,
            last_key: false,
        };
        assert_eq!(browser_to_focus(&[other, last, here]), Some(2));
        assert_eq!(browser_to_focus(&[other, last]), Some(1));
        assert_eq!(browser_to_focus(&[other, other]), Some(0));
        assert_eq!(browser_to_focus(&[]), None);
    }
}
