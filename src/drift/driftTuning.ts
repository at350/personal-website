/* Every number that shapes Drift's motion, in one place: how the air pushes,
   how pages keep clear of one another, how a hand holds one and how the pile
   lands. The modules beside this one hold the rules that read them. */

/** Matches the real stack pitch so the landed pile occupies the same slab the
    resting book's stack boxes render. */
export const DRIFT_LAYER_GAP = 2.3;
/** Gravity fades over roughly a second; each leaf takes this long to loosen. */
export const DRIFT_RELEASE_SECONDS = 1.0;
/** Extra per-leaf delay so the book comes apart as a cascade, not a pop. */
export const DRIFT_RELEASE_STAGGER = 0.55;
export const REFERENCE_PAGE_WIDTH = 560;

export const LINEAR_DAMPING = 0.5;
export const ANGULAR_DAMPING = 0.55;
export const GRABBED_EXTRA_DAMPING = 2.4;
export const DRIFT_MAX_SPEED = 520;
export const DRIFT_MAX_SPIN = 2.4;
/** Angular velocity splits into two halves with very different prices.
    ROLL — spin about the sheet's own normal — wheels the page in its own
    plane without moving that plane through depth, so it costs the clearance
    budget nothing at all. TUMBLE — everything else — swings the plane
    through depth, and is the whole reason the pile needs gaps. Damping and
    capping the two together made the free half as scarce as the costly one,
    which is why a windstorm read as a slow shuffle. Roll is now allowed to
    be genuinely fast, and to hold its speed far longer than a tumble does. */
export const DRIFT_MAX_ROLL = 5.2;
export const ROLL_DAMPING_RATIO = 0.42;

/** Pages fly at a fraction of their resting size. Eleven full-size sheets
    cover three times the viewport, so they overlap almost everywhere and the
    depth budget is spent entirely on keeping that pile apart — which is what
    left them too flat to read as weather. Shrinking them buys twice over:
    the overlapping area falls with the SQUARE of the scale, and each page's
    depth reach falls linearly with it. Rides in and out on release, so the
    book comes apart and reassembles at its true size. */
export const DRIFT_PAGE_SCALE = 0.58;

export const AMBIENT_ACCEL = 46;
/** Angular acceleration amplitude (rad/s²). All three axes carry real
    energy now — pages pitch, yaw, and roll; the depth projection prices
    every tilt, so tumble no longer needs to be roll-only to stay safe. */
export const AMBIENT_TORQUE = 0.5;
/** The air's own spin, applied about each sheet's normal. Free of the depth
    budget, so this is where the storm's energy can go without ever pushing
    two pages through one another. */
export const AMBIENT_ROLL_TORQUE = 0.85;
/** Paper drifting in still air settles broadside-on — eventually. This is
    the one torque that actively works against the look: it turns pages to
    face the camera, and a page facing the camera is a page not turning. Kept
    barely strong enough to stop sheets ending up permanently edge-on. */
export const ALIGN_TORQUE = 0.15;
/** Hard ceiling (~62°) on the out-of-plane tilt: deep enough to read as
    paper wheeling through the air, bounded enough that the depth projection
    can always price a gap that fits the containment volume. In-plane roll
    stays unlimited — pages spin freely. */
export const SWING_CAP = 0.8;
/** A pinched page stays flat in the hand: the held leaf keeps a shallow
    tilt so the pile it is swept through only ever needs modest gaps to
    part around it — the grabbed leaf barely yields in the projection. */
export const GRABBED_SWING_CAP = 0.35;

/** Two leaves whose centers overlap in the viewing plane should hold this
    much depth between them; inside it a soft shuffle pushes them apart,
    depth-first with a broad lateral shrug that also scatters the pile
    across the viewport. Comfort spacing only — the hard guarantee is the
    depth projection below. */
export const PAIR_XY_REACH_RATIO = 0.85;
export const PAIR_Z_CLEARANCE = 84;
export const PAIR_PUSH_ACCEL = 900;
export const PAIR_LATERAL_ACCEL = 170;

/** Non-penetration, position-based: after integration, any two released
    leaves whose footprints overlap in the viewing plane are PROJECTED apart
    in depth until their gap covers both sheets' actual reach — a flex
    budget plus each tilted plane's true depth extent (sin of its tilt times
    its scaled half-diagonal), discounted by how far off-center the pair
    sits: two tilted planes can only cross where they overlap, so an
    edge-brushing pair needs a fraction of a concentric pair's gap. Scaled
    by release so the resting pile can exist, rate-limited so neighbours
    part instead of teleporting — EXCEPT when a true slab overlap already
    exists, which resolves at panic speed because visible clipping is worse
    than a fast shove. Skipped entirely during the landing collapse. */
export const PAIR_HARD_X_RATIO = 1.3;
export const PAIR_HARD_Y_RATIO = 1.15;
/** How far a flexing sheet may stray from its rigid carrier. Everything
    below separates CARRIERS, but what the eye sees is the sheet: flutter bow
    plus follow lag put the drawn surface tens of pixels off the plane this
    projection reasons about, so that displacement has to be bounded for the
    guarantee to mean anything on screen. Measured before the clamp existed:
    a still page bowed ~17px and a fast one reached 38px. */
/** Resolution of the measured deviation grid over each page. Sheets are
    curvature-constrained and therefore smooth, so a coarse grid captures
    their shape; each cell stores the extremes of every vertex inside it, so
    sampling stays conservative rather than missing a local spike. */
export const DRIFT_DEV_GRID = 4;
export const DRIFT_DEV_CELLS = DRIFT_DEV_GRID * DRIFT_DEV_GRID;
/** A safety bound on sheet deviation. With clearance now measured from the
    real surfaces this no longer buys gap — it only keeps one pathological
    frame from outrunning the one-frame-stale measurement below. */
export const DRIFT_SHEET_MAX_DEVIATION = 46;
/** Slack over the measured surface separation: one frame of staleness (the
    grids describe last frame's sheets) plus solver discreteness. It no
    longer has to cover the worst bow imaginable, because the requirement
    now measures the bow that is actually there. */
export const PAIR_FLEX_SLACK = 12;
/** Sweeps of the final floor-only pass; it converges fast because the floor
    it enforces is small enough to always fit the depth range. */
export const FLEX_FLOOR_SWEEPS = 4;
/** Sweeps of the two-sided stack relaxation per frame. */
export const STACK_RELAXATIONS = 3;
/** Closed loop on the crowd flattening. Residual violation the solver may
    leave before the pile is pressed flatter, and the rates it tightens and
    releases at — fast enough to answer a gust, slow enough that pages are
    not visibly snapped flat. */
export const CROWD_TOLERANCE = 0.5;
export const CROWD_TIGHTEN = 0.8;
export const CROWD_RELEASE = 1.015;
export const CROWD_MIN_CAP = 0.05;
/** Depth corrections are nearly invisible on screen — the perspective
    counter-scale holds apparent size constant — so the stack passes may
    move leaves briskly along z without reading as snaps. */
export const PAIR_HARD_PANIC_STEP = 9000;
export const PAIR_LATERAL_RELIEF = 0.9;
/** Crowded pages press flat: each overlapping neighbour multiplies the
    broadside restoring torque, cutting the tilt reach that drives the
    depth demand in the first place. */
export const CROWD_ALIGN_BOOST = 2.2;
/** Sheets buried in a crowd are shielded from the wind: force and torque
    fade with neighbours, so piles peel from the outside in instead of the
    whole column being spun past what the depth range can hold. */
export const CROWD_WIND_SHIELD = 0.8;
export const CROWD_SPIN_DAMPING = 0.7;
export const HARD_Z_FLOOR_RATIO = -1.16;
export const HARD_Z_HEADROOM = 40;
export const DRIFT_CURRENT_ACCEL = 900;
export const DRIFT_CURRENT_RADIUS_RATIO = 0.75;
export const DRIFT_PUFF_SPEED = 420;
export const DRIFT_PUFF_RADIUS_RATIO = 1.1;
/** Pointer travel (px) within which a press still counts as a tap. Beyond
    it the press was a drag, and dragging a leaf must not also blast it. */
export const DRIFT_TAP_SLOP = 6;
/** Tumble imparted by a gust. A sheet hit dead centre has no lever arm for
    the radial shove, so without this the very case that should react most —
    a click in the middle of a page — would barely move at all. */
export const PUFF_TUMBLE = 1.5;
/** The cursor's own motion is the wind. Its velocity across the page plane
    couples into every nearby leaf, so a fast sweep fans the pile in the
    sweep direction instead of merely parting it radially. */
export const GUST_WAKE_COUPLING = 0.6;
export const GUST_WAKE_RADIUS_RATIO = 1.05;
export const GUST_WAKE_SPEED_CAP = 2600;
export const GUST_WAKE_DISPERSION = 0.9;

export const SEPARATION_SPEED = 130;
export const SEPARATION_SPIN = 0.6;

export const CONTAIN_ACCEL = 7;
export const CONTAIN_BRAKE = 3;
export const CONTAIN_MARGIN_X_RATIO = 0.45;
export const CONTAIN_MARGIN_Y_RATIO = 0.42;
/** The drift volume reaches far BEHIND the resting page plane — empty white
    void, and the cheapest clearance there is. Every pair of overlapping
    pages needs depth between them, so depth is the currency the whole pile
    turns and folds on; there is nothing back there to crowd, and a page that
    drifts into it simply reads a little further away. */
export const CONTAIN_Z_MIN_RATIO = -1.1;
/** Deep enough toward the camera that eleven sheets can layer with real
    clearance; the perspective-aware x/y bounds shrink to compensate. */
export const CONTAIN_Z_MAX_RATIO = 0.82;

export const GRAB_STIFFNESS = 60;
export const GRAB_DAMPING = 15.5;
export const GRAB_PICK_PAD = 6;
/** A held page rises gently toward the reader's hand — to the middle of the
    depth range, so the pile keeps headroom to clear over or under it. */
export const GRAB_LIFT_RATE = 2;
export const GRAB_LIFT_BAND = 0.55;
/** The hand's bow wave flattens the pages it sweeps past: leaves near the
    held one get their broadside restoring torque multiplied, dropping their
    tilt reach — and with it the depth gap they need — before contact. */
export const GRAB_WAKE_ALIGN_BOOST = 3.5;

export const DRIFT_LAND_RATE = 3.2;
export const LAND_BRAKE = 6;
export const DRIFT_LAND_DISTANCE = 0.5;
export const DRIFT_LAND_SPEED = 2;
export const DRIFT_LAND_SPIN = 0.01;
/** cos(half-angle) for ~0.002 rad of total orientation error. */
export const LAND_ALIGNMENT = 0.9999995;

/** Floor on how much a crowded page may still bend. */
export const DRIFT_FLEX_FLOOR = 0.3;
