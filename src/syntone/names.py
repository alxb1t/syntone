"""Two-word names for tracks, such as "Slow Lantern"."""

from collections.abc import Iterable, Iterator
from itertools import count

# Quiet, concrete words, in British spelling. Some of the first list are nouns: "Glass Harbour".
ADJECTIVES = (
    "Alpine", "Amber", "Ancient", "Arctic", "Ashen", "Autumn", "Balmy", "Birch", "Blue", "Brass",
    "Bright", "Bronze", "Calm", "Cedar", "Chalk", "Clay", "Clear", "Cobalt", "Cool", "Copper",
    "Coral", "Damp", "Dappled", "Dark", "Deep", "Dim", "Distant", "Drifting", "Dusky", "Eastern",
    "Elm", "Empty", "Evening", "Faded", "Faint", "Fallen", "Floating", "Foggy", "Folded", "Frozen",
    "Gentle", "Gilded", "Glass", "Gleaming", "Glowing", "Golden", "Granite", "Green", "Grey",
    "Hazy", "Hidden", "High", "Hollow", "Hushed", "Idle", "Indigo", "Iron", "Ivory", "Jade", "Late",
    "Leaden", "Linen", "Lofty", "Lone", "Long", "Low", "Lunar", "Marble", "Mellow", "Midnight",
    "Misty", "Mossy", "Muted", "Narrow", "Nearby", "Night", "Northern", "Oaken", "Ochre", "Open",
    "Painted", "Pale", "Paper", "Patient", "Pearl", "Pewter", "Pine", "Plain", "Polar", "Quiet",
    "Resting", "Rolling", "Rosy", "Russet", "Rustic", "Sandy", "Secret", "Silent", "Silken",
    "Silver", "Slate", "Sleepy", "Slow", "Smooth", "Soft", "Southern", "Sparse", "Steady", "Steel",
    "Still", "Summer", "Sunken", "Sunlit", "Timber", "Tranquil", "Twilight", "Umber", "Upland",
    "Velvet", "Violet", "Wandering", "Warm", "Weathered", "Western", "White", "Wide", "Windy",
    "Winter", "Wooden", "Woollen", "Woven",
)  # fmt: skip

NOUNS = (
    "Anchor", "Arbour", "Archway", "Attic", "Avenue", "Balcony", "Barge", "Basin", "Bay", "Beacon",
    "Bell", "Boathouse", "Breeze", "Bridge", "Brook", "Canal", "Candle", "Canyon", "Cape",
    "Causeway", "Cavern", "Clearing", "Cliff", "Cloud", "Coast", "Compass", "Copse", "Corridor",
    "Cottage", "Courtyard", "Cove", "Creek", "Dawn", "Delta", "Doorway", "Dune", "Echo",
    "Embankment", "Ember", "Estuary", "Fern", "Ferry", "Field", "Fjord", "Footpath", "Forest",
    "Fountain", "Freight", "Frost", "Garden", "Gate", "Glacier", "Glade", "Glen", "Grove", "Gully",
    "Harbour", "Haven", "Headland", "Hearth", "Hillside", "Horizon", "Inlet", "Island", "Jetty",
    "Kiln", "Ladder", "Lagoon", "Lake", "Lamp", "Landing", "Lane", "Lantern", "Ledge", "Lighthouse",
    "Loom", "Mantle", "Marsh", "Meadow", "Mill", "Mirror", "Monsoon", "Moor", "Mountain", "Oasis",
    "Observatory", "Orbit", "Orchard", "Passage", "Path", "Pavilion", "Peninsula", "Pier",
    "Plateau", "Pond", "Porch", "Prairie", "Quarry", "Quay", "Raft", "Railway", "Rainfall", "Reef",
    "Reservoir", "Ridge", "Ripple", "River", "Rooftop", "Sail", "Satellite", "Shade", "Shadow",
    "Shelter", "Shore", "Skylight", "Snowfall", "Spire", "Spring", "Staircase", "Station", "Stream",
    "Street", "Sundial", "Terrace", "Thicket", "Tide", "Tower", "Trail", "Train", "Tram", "Tunnel",
    "Valley", "Veranda", "Viaduct", "Village", "Voyage", "Waterfall", "Wave", "Wharf", "Willow",
    "Window", "Yard",
)  # fmt: skip

COMBINATIONS = len(ADJECTIVES) * len(NOUNS)

# From one name to the next in the fixed order: 80 adjectives and 55 nouns on, so that neighbours
# share no word. It has no factor in common with COMBINATIONS, so the order holds every name once.
STEP = 80 * len(NOUNS) + 55


def name_for(seed: int, taken: Iterable[str]) -> str:
    """The name of the track made from `seed`: the first in the fixed order that is not taken."""
    taken = frozenset(taken)
    return next(name for name in _in_order(seed) if name not in taken)


def _in_order(seed: int) -> Iterator[str]:
    """The fixed order from where `seed` starts: every name, then every name with a 2, a 3, …"""
    for tries in count():
        adjective, noun = divmod((seed + tries) * STEP % COMBINATIONS, len(NOUNS))
        name = f"{ADJECTIVES[adjective]} {NOUNS[noun]}"
        number = tries // COMBINATIONS + 1
        yield name if number == 1 else f"{name} {number}"
