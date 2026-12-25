//! PetCursor's coordinate system uses ground X, ground depth Z, and height Y.
//! The WASM interface borrows one flat buffer per synchronous call. No pointer
//! escapes into the JS model, and no heap allocation is needed for a pose.
use std::cell::UnsafeCell;
mod contour;
mod motion;
mod pose;

type Buffer = [f64; 144];
thread_local! { static WORK: UnsafeCell<Buffer> = const { UnsafeCell::new([0.;144]) }; }

#[no_mangle]
pub extern "C" fn buffer() -> *mut f64 {
    WORK.with(|c| c.get().cast())
}

#[no_mangle]
pub extern "C" fn advance() {
    // Single-threaded JS calls this after writing the input. No host callbacks.
    WORK.with(|c| motion::advance(unsafe { &mut *c.get() }));
}

#[no_mangle]
pub extern "C" fn project() {
    WORK.with(|c| pose::project(unsafe { &mut *c.get() }));
}
