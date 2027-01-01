/// All that this app writes, and what it reads of one track when that is to play, as `docs/library.md`
/// has it.
enum Statement {
    static let beats = "SELECT beats FROM tracks WHERE id = :track"
    static let like = """
        INSERT INTO verdicts (track, liked, heard) VALUES (:track, 1, 1)
        ON CONFLICT (track) DO UPDATE SET liked = 1, heard = 1
        """
    static let takeLikeBack = "UPDATE verdicts SET liked = 0 WHERE track = :track"
    static let notForMe = """
        INSERT INTO verdicts (track, not_for_me_at, heard)
        VALUES (:track, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 1)
        ON CONFLICT (track) DO UPDATE SET not_for_me_at = excluded.not_for_me_at, heard = 1
        """
    static let selection = """
        UPDATE player SET favourites = :favourites, category = :category, mood = :mood
        """
    static let pulse = "UPDATE moods SET pulse = :pulse WHERE name = :mood"
}
