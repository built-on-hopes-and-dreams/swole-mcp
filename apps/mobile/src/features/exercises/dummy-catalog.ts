/**
 * DUMMY exercise source until the catalog lands in the DB (docs/features/exercise-catalog.md).
 * Generated from data/exercises/exercises.json: catalog `weight` → `load` (or `added_load` for
 * bodyweight moves), values in SI. Replace with the real catalog query; keep the CatalogExercise shape.
 */
import type { CatalogExercise } from './types';

export const DUMMY_CATALOG: readonly CatalogExercise[] = [
  {
    "id": "cat-bench",
    "name": "Barbell Bench Press - Medium Grip",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 50,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "mid-chest",
        "share": 0.28
      },
      {
        "slug": "lower-chest",
        "share": 0.18
      },
      {
        "slug": "upper-chest",
        "share": 0.12
      },
      {
        "slug": "triceps-lateral-head",
        "share": 0.12
      },
      {
        "slug": "triceps-long-head",
        "share": 0.1
      },
      {
        "slug": "triceps-medial-head",
        "share": 0.06
      },
      {
        "slug": "front-delt",
        "share": 0.1
      },
      {
        "slug": "serratus-anterior",
        "share": 0.04
      }
    ],
    "description": "Lie back on a flat bench. Using a medium width grip (a grip that creates a 90-degree angle in the middle of the movement between the forearms and the upper arms), lift the bar from the rack and hold it straight over you with your arms locked. This will be your starting position. From the starting position, breathe in and begin coming down slowly until the bar touches your middle chest.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Barbell_Bench_Press_-_Medium_Grip/0.jpg"
  },
  {
    "id": "cat-incline-dumbbell-bench-with-palms-facing-in",
    "name": "Incline Dumbbell Bench With Palms Facing In",
    "equipment": [
      "dumbbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 16,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "upper-chest",
        "share": 0.42
      },
      {
        "slug": "front-delt",
        "share": 0.2
      },
      {
        "slug": "triceps-lateral-head",
        "share": 0.14
      },
      {
        "slug": "triceps-medial-head",
        "share": 0.12
      },
      {
        "slug": "triceps-long-head",
        "share": 0.08
      },
      {
        "slug": "serratus-anterior",
        "share": 0.04
      }
    ],
    "description": "Lie back on an incline bench with a dumbbell on each hand on top of your thighs. The palms of your hand will be facing each other. By using your thighs to help you get the dumbbells up, clean the dumbbells one arm at a time so that you can hold them at shoulder width. Once at shoulder width, keep the palms of your hands with a neutral grip (palms facing each other).",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Incline_Dumbbell_Bench_With_Palms_Facing_In/0.jpg"
  },
  {
    "id": "cat-ohp",
    "name": "Standing Military Press",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 50,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "front-delt",
        "share": 0.38
      },
      {
        "slug": "triceps-long-head",
        "share": 0.14
      },
      {
        "slug": "triceps-lateral-head",
        "share": 0.12
      },
      {
        "slug": "triceps-medial-head",
        "share": 0.12
      },
      {
        "slug": "side-delt",
        "share": 0.1
      },
      {
        "slug": "upper-traps",
        "share": 0.06
      },
      {
        "slug": "upper-chest",
        "share": 0.05
      },
      {
        "slug": "serratus-anterior",
        "share": 0.02
      },
      {
        "slug": "infraspinatus",
        "share": 0.01
      }
    ],
    "description": "Start by placing a barbell that is about chest high on a squat rack. Once you have selected the weights, grab the barbell using a pronated (palms facing forward) grip. Make sure to grip the bar wider than shoulder width apart from each other. Slightly bend the knees and place the barbell on your collar bone. Lift the barbell up keeping it lying on your chest.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Standing_Military_Press/0.jpg"
  },
  {
    "id": "cat-cable-seated-lateral-raise",
    "name": "Cable Seated Lateral Raise",
    "equipment": [
      "cable"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 20,
      "reps": 12
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "side-delt",
        "share": 0.72
      },
      {
        "slug": "supraspinatus",
        "share": 0.03
      },
      {
        "slug": "mid-traps",
        "share": 0.08
      },
      {
        "slug": "upper-traps",
        "share": 0.07
      },
      {
        "slug": "rhomboid-major",
        "share": 0.05
      },
      {
        "slug": "lower-traps",
        "share": 0.03
      },
      {
        "slug": "front-delt",
        "share": 0.02
      }
    ],
    "description": "Stand in the middle of two low pulleys that are opposite to each other and place a flat bench right behind you (in perpendicular fashion to you; the narrow edge of the bench should be the one behind you). Select the weight to be used on each pulley. Now sit at the edge of the flat bench behind you with your feet placed in front of your knees.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Cable_Seated_Lateral_Raise/0.jpg"
  },
  {
    "id": "cat-triceps-pushdown",
    "name": "Triceps Pushdown",
    "equipment": [
      "cable"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 20,
      "reps": 12
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "triceps-long-head",
        "share": 0.4
      },
      {
        "slug": "triceps-lateral-head",
        "share": 0.33
      },
      {
        "slug": "triceps-medial-head",
        "share": 0.27
      }
    ],
    "description": "Attach a straight or angled bar to a high pulley and grab with an overhand grip (palms facing down) at shoulder width. Standing upright with the torso straight and a very small inclination forward, bring the upper arms close to your body and perpendicular to the floor. The forearms should be pointing up towards the pulley as they hold the bar. This is your starting position.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Triceps_Pushdown/0.jpg"
  },
  {
    "id": "cat-dips-chest-version",
    "name": "Dips - Chest Version",
    "equipment": [
      "other"
    ],
    "bodyFraction": 1,
    "metrics": [
      "added_load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "added_load": 10,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "lower-chest",
        "share": 0.35
      },
      {
        "slug": "mid-chest",
        "share": 0.25
      },
      {
        "slug": "upper-chest",
        "share": 0.08
      },
      {
        "slug": "pec-minor",
        "share": 0.07
      },
      {
        "slug": "front-delt",
        "share": 0.1
      },
      {
        "slug": "serratus-anterior",
        "share": 0.05
      },
      {
        "slug": "triceps-lateral-head",
        "share": 0.04
      },
      {
        "slug": "triceps-long-head",
        "share": 0.04
      },
      {
        "slug": "triceps-medial-head",
        "share": 0.02
      }
    ],
    "description": "For this exercise you will need access to parallel bars. To get yourself into the starting position, hold your body at arms length (arms locked) above the bars. While breathing in, lower yourself slowly with your torso leaning forward around 30 degrees or so and your elbows flared out slightly until you feel a slight stretch in the chest.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Dips_-_Chest_Version/0.jpg"
  },
  {
    "id": "cat-bent-over-barbell-row",
    "name": "Bent Over Barbell Row",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 50,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "rhomboid-major",
        "share": 0.25
      },
      {
        "slug": "mid-traps",
        "share": 0.2
      },
      {
        "slug": "lower-traps",
        "share": 0.15
      },
      {
        "slug": "latissimus-dorsi",
        "share": 0.15
      },
      {
        "slug": "rear-delt",
        "share": 0.1
      },
      {
        "slug": "biceps-long-head",
        "share": 0.075
      },
      {
        "slug": "biceps-short-head",
        "share": 0.075
      }
    ],
    "description": "Holding a barbell with a pronated grip (palms facing down), bend your knees slightly and bring your torso forward, by bending at the waist, while keeping the back straight until it is almost parallel to the floor. Tip: Make sure that you keep the head up. The barbell should hang directly in front of you as your arms hang perpendicular to the floor and your torso. This is your starting position.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Bent_Over_Barbell_Row/0.jpg"
  },
  {
    "id": "cat-lat-pulldown",
    "name": "Wide-Grip Lat Pulldown",
    "equipment": [
      "cable"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 30,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "latissimus-dorsi",
        "share": 0.5
      },
      {
        "slug": "rear-delt",
        "share": 0.1
      },
      {
        "slug": "rhomboid-major",
        "share": 0.1
      },
      {
        "slug": "biceps-long-head",
        "share": 0.0833
      },
      {
        "slug": "biceps-short-head",
        "share": 0.0833
      },
      {
        "slug": "mid-traps",
        "share": 0.0667
      },
      {
        "slug": "teres-major",
        "share": 0.0667
      }
    ],
    "description": "Sit down on a pull-down machine with a wide bar attached to the top pulley. Make sure that you adjust the knee pad of the machine to fit your height. These pads will prevent your body from being raised by the resistance attached to the bar. Grab the bar with the palms facing forward using the prescribed grip. Note on grips: For a wide grip, your hands need to be spaced out at a distance wider than shoulder width.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Wide-Grip_Lat_Pulldown/0.jpg"
  },
  {
    "id": "cat-pullups-bodyweight",
    "name": "Pullups",
    "equipment": [
      "bodyweight"
    ],
    "bodyFraction": 1,
    "metrics": [
      "added_load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "reps": 10,
      "added_load": 0
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "latissimus-dorsi",
        "share": 0.35
      },
      {
        "slug": "biceps-long-head",
        "share": 0.18
      },
      {
        "slug": "biceps-short-head",
        "share": 0.12
      },
      {
        "slug": "lower-traps",
        "share": 0.1
      },
      {
        "slug": "brachialis",
        "share": 0.08
      },
      {
        "slug": "infraspinatus",
        "share": 0.07
      },
      {
        "slug": "teres-major",
        "share": 0.05
      },
      {
        "slug": "brachioradialis",
        "share": 0.05
      }
    ],
    "description": "Grab the pull-up bar with the palms facing forward using the prescribed grip. Note on grips: For a wide grip, your hands need to be spaced out at a distance wider than your shoulder width. For a medium grip, your hands need to be spaced out at a distance equal to your shoulder width and for a close grip at a distance smaller than your shoulder width.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Pullups/0.jpg"
  },
  {
    "id": "cat-face-pull",
    "name": "Face Pull",
    "equipment": [
      "cable"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 30,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "rear-delt",
        "share": 0.3
      },
      {
        "slug": "infraspinatus",
        "share": 0.15
      },
      {
        "slug": "teres-minor",
        "share": 0.1
      },
      {
        "slug": "rhomboid-major",
        "share": 0.15
      },
      {
        "slug": "rhomboid-minor",
        "share": 0.05
      },
      {
        "slug": "mid-traps",
        "share": 0.12
      },
      {
        "slug": "lower-traps",
        "share": 0.1
      },
      {
        "slug": "biceps-long-head",
        "share": 0.03
      }
    ],
    "description": "Facing a high pulley with a rope or dual handles attached, pull the weight directly towards your face, separating your hands as you do so. Keep your upper arms parallel to the ground.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Face_Pull/0.jpg"
  },
  {
    "id": "cat-curl",
    "name": "Dumbbell Bicep Curl",
    "equipment": [
      "dumbbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 12,
      "reps": 12
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "biceps-long-head",
        "share": 0.42
      },
      {
        "slug": "biceps-short-head",
        "share": 0.33
      },
      {
        "slug": "brachialis",
        "share": 0.12
      },
      {
        "slug": "brachioradialis",
        "share": 0.1
      },
      {
        "slug": "supinator",
        "share": 0.03
      }
    ],
    "description": "Stand up straight with a dumbbell in each hand at arm's length. Keep your elbows close to your torso and rotate the palms of your hands until they are facing forward. This will be your starting position. Now, keeping the upper arms stationary, exhale and curl the weights while contracting your biceps. Continue to raise the weights until your biceps are fully contracted and the dumbbells are at shoulder level.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Dumbbell_Bicep_Curl/0.jpg"
  },
  {
    "id": "cat-hammer-curls",
    "name": "Hammer Curls",
    "equipment": [
      "dumbbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 12,
      "reps": 12
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "brachialis",
        "share": 0.32
      },
      {
        "slug": "brachioradialis",
        "share": 0.28
      },
      {
        "slug": "biceps-long-head",
        "share": 0.2
      },
      {
        "slug": "biceps-short-head",
        "share": 0.15
      },
      {
        "slug": "flexor-carpi-radialis",
        "share": 0.03
      },
      {
        "slug": "pronator-teres-superficial",
        "share": 0.02
      }
    ],
    "description": "Stand up with your torso upright and a dumbbell on each hand being held at arms length. The elbows should be close to the torso. The palms of the hands should be facing your torso. This will be your starting position. Now, while holding your upper arm stationary, exhale and curl the weight forward while contracting the biceps.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Hammer_Curls/0.jpg"
  },
  {
    "id": "cat-squat",
    "name": "Barbell Squat",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 80,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "vastus-lateralis",
        "share": 0.22
      },
      {
        "slug": "vastus-medialis",
        "share": 0.2
      },
      {
        "slug": "rectus-femoris",
        "share": 0.15
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.18
      },
      {
        "slug": "semitendinosus",
        "share": 0.06
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.05
      },
      {
        "slug": "iliocostalis-lumborum",
        "share": 0.08
      },
      {
        "slug": "gastrocnemius-lateral",
        "share": 0.03
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.03
      }
    ],
    "description": "This exercise is best performed inside a squat rack for safety purposes. To begin, first set the bar on a rack to just below shoulder level. Once the correct height is chosen and the bar is loaded, step under the bar and place the back of your shoulders (slightly below the neck) across it.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Barbell_Squat/0.jpg"
  },
  {
    "id": "cat-rdl",
    "name": "Romanian Deadlift",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 80,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "semitendinosus",
        "share": 0.14
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.13
      },
      {
        "slug": "biceps-femoris-short-head",
        "share": 0.12
      },
      {
        "slug": "semimembranosus",
        "share": 0.12
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.2
      },
      {
        "slug": "iliocostalis-lumborum",
        "share": 0.05
      },
      {
        "slug": "longissimus-thoracis",
        "share": 0.05
      },
      {
        "slug": "iliocostalis-thoracis",
        "share": 0.04
      },
      {
        "slug": "spinalis-thoracis",
        "share": 0.04
      },
      {
        "slug": "soleus",
        "share": 0.05
      },
      {
        "slug": "gastrocnemius-lateral",
        "share": 0.03
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.03
      }
    ],
    "description": "Put a barbell in front of you on the ground and grab it using a pronated (palms facing down) grip that a little wider than shoulder width. Tip: Depending on the weight used, you may need wrist wraps to perform the exercise and also a raised platform in order to allow for better range of motion. Bend the knees slightly and keep the shins vertical, hips back and back straight. This will be your starting position.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Romanian_Deadlift/0.jpg"
  },
  {
    "id": "cat-leg-press",
    "name": "Leg Press",
    "equipment": [
      "machine"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 120,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "rectus-femoris",
        "share": 0.22
      },
      {
        "slug": "vastus-lateralis",
        "share": 0.2
      },
      {
        "slug": "vastus-medialis",
        "share": 0.18
      },
      {
        "slug": "vastus-intermedius",
        "share": 0.15
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.1
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.06
      },
      {
        "slug": "semitendinosus",
        "share": 0.04
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.05
      }
    ],
    "description": "Using a leg press machine, sit down on the machine and place your legs on the platform directly in front of you at a medium (shoulder width) foot stance. (Note: For the purposes of this discussion we will use the medium stance described above which targets overall development; however you can choose any of the three stances described in the foot positioning section).",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Leg_Press/0.jpg"
  },
  {
    "id": "cat-barbell-hip-thrust",
    "name": "Barbell Hip Thrust",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 80,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "gluteus-maximus",
        "share": 0.55
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.12
      },
      {
        "slug": "biceps-femoris-short-head",
        "share": 0.06
      },
      {
        "slug": "semitendinosus",
        "share": 0.06
      },
      {
        "slug": "semimembranosus",
        "share": 0.05
      },
      {
        "slug": "iliocostalis-lumborum",
        "share": 0.08
      },
      {
        "slug": "longissimus-thoracis",
        "share": 0.05
      },
      {
        "slug": "rectus-femoris",
        "share": 0.03
      }
    ],
    "description": "Begin seated on the ground with a bench directly behind you. Have a loaded barbell over your legs. Using a fat bar or having a pad on the bar can greatly reduce the discomfort caused by this exercise. Roll the bar so that it is directly above your hips, and lean back against the bench so that your shoulder blades are near the top of it.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Barbell_Hip_Thrust/0.jpg"
  },
  {
    "id": "cat-barbell-deadlift",
    "name": "Barbell Deadlift",
    "equipment": [
      "barbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "load": 50,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "iliocostalis-lumborum",
        "share": 0.15
      },
      {
        "slug": "longissimus-thoracis",
        "share": 0.12
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.12
      },
      {
        "slug": "semitendinosus",
        "share": 0.1
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.08
      },
      {
        "slug": "rectus-femoris",
        "share": 0.08
      },
      {
        "slug": "vastus-lateralis",
        "share": 0.08
      },
      {
        "slug": "vastus-medialis",
        "share": 0.07
      },
      {
        "slug": "latissimus-dorsi",
        "share": 0.07
      },
      {
        "slug": "biceps-femoris-short-head",
        "share": 0.04
      },
      {
        "slug": "upper-traps",
        "share": 0.04
      },
      {
        "slug": "brachioradialis",
        "share": 0.03
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.02
      }
    ],
    "description": "Stand in front of a loaded barbell. While keeping the back as straight as possible, bend your knees, bend forward and grasp the bar using a medium (shoulder width) overhand grip. This will be the starting position of the exercise. Tip: If it is difficult to hold on to the bar with this grip, alternate your grip or use wrist straps.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Barbell_Deadlift/0.jpg"
  },
  {
    "id": "cat-plank",
    "name": "Plank",
    "equipment": [
      "bodyweight"
    ],
    "bodyFraction": 0,
    "metrics": [
      "duration"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "duration": 45
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "rectus-abdominis",
        "share": 0.35
      },
      {
        "slug": "transversus-abdominis",
        "share": 0.25
      },
      {
        "slug": "external-oblique",
        "share": 0.15
      },
      {
        "slug": "internal-oblique",
        "share": 0.1
      },
      {
        "slug": "multifidus-lumborum",
        "share": 0.08
      },
      {
        "slug": "longissimus-thoracis",
        "share": 0.07
      }
    ],
    "description": "Get into a prone position on the floor, supporting your weight on your toes and your forearms. Your arms are bent and directly below the shoulder. Keep your body straight at all times, and hold this position as long as possible. To increase difficulty, an arm or leg can be raised.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Plank/0.jpg"
  },
  {
    "id": "cat-running-treadmill",
    "name": "Running, Treadmill",
    "equipment": [
      "treadmill"
    ],
    "bodyFraction": 0,
    "metrics": [
      "duration",
      "distance"
    ],
    "setTypes": [
      "warmup",
      "main",
      "cooldown"
    ],
    "defaults": {
      "duration": 1200,
      "distance": 4000
    },
    "defaultSetCount": 1,
    "muscles": [
      {
        "slug": "vastus-lateralis",
        "share": 0.14
      },
      {
        "slug": "vastus-medialis",
        "share": 0.13
      },
      {
        "slug": "rectus-femoris",
        "share": 0.12
      },
      {
        "slug": "vastus-intermedius",
        "share": 0.11
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.12
      },
      {
        "slug": "gastrocnemius-lateral",
        "share": 0.09
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.08
      },
      {
        "slug": "soleus",
        "share": 0.07
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.05
      },
      {
        "slug": "semitendinosus",
        "share": 0.05
      },
      {
        "slug": "semimembranosus",
        "share": 0.04
      }
    ],
    "description": "To begin, step onto the treadmill and select the desired option from the menu. Most treadmills have a manual setting, or you can select a program to run. Typically, you can enter your age and weight to estimate the amount of calories burned during exercise. Elevation can be adjusted to change the intensity of the workout.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Running_Treadmill/0.jpg"
  },
  {
    "id": "cat-one-arm-dumbbell-row",
    "name": "One-Arm Dumbbell Row",
    "equipment": [
      "dumbbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "left",
      "right",
      "cooldown"
    ],
    "defaults": {
      "load": 16,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "latissimus-dorsi",
        "share": 0.3
      },
      {
        "slug": "rhomboid-major",
        "share": 0.15
      },
      {
        "slug": "rhomboid-minor",
        "share": 0.05
      },
      {
        "slug": "mid-traps",
        "share": 0.12
      },
      {
        "slug": "lower-traps",
        "share": 0.05
      },
      {
        "slug": "rear-delt",
        "share": 0.08
      },
      {
        "slug": "biceps-long-head",
        "share": 0.08
      },
      {
        "slug": "biceps-short-head",
        "share": 0.07
      },
      {
        "slug": "brachialis",
        "share": 0.05
      },
      {
        "slug": "teres-major",
        "share": 0.05
      }
    ],
    "description": "Choose a flat bench and place a dumbbell on each side of it. Place the right leg on top of the end of the bench, bend your torso forward from the waist until your upper body is parallel to the floor, and place your right hand on the other end of the bench for support. Use the left hand to pick up the dumbbell on the floor and hold the weight while keeping your lower back straight.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/One-Arm_Dumbbell_Row/0.jpg"
  },
  {
    "id": "cat-dumbbell-rear-lunge",
    "name": "Dumbbell Rear Lunge",
    "equipment": [
      "dumbbell"
    ],
    "bodyFraction": 0,
    "metrics": [
      "load",
      "reps"
    ],
    "setTypes": [
      "warmup",
      "main",
      "left",
      "right",
      "cooldown"
    ],
    "defaults": {
      "load": 20,
      "reps": 8
    },
    "defaultSetCount": 3,
    "muscles": [
      {
        "slug": "vastus-lateralis",
        "share": 0.14
      },
      {
        "slug": "vastus-medialis",
        "share": 0.13
      },
      {
        "slug": "rectus-femoris",
        "share": 0.11
      },
      {
        "slug": "vastus-intermedius",
        "share": 0.09
      },
      {
        "slug": "gluteus-maximus",
        "share": 0.16
      },
      {
        "slug": "gluteus-medius",
        "share": 0.08
      },
      {
        "slug": "semitendinosus",
        "share": 0.06
      },
      {
        "slug": "biceps-femoris-long-head",
        "share": 0.05
      },
      {
        "slug": "semimembranosus",
        "share": 0.04
      },
      {
        "slug": "biceps-femoris-short-head",
        "share": 0.02
      },
      {
        "slug": "gastrocnemius-lateral",
        "share": 0.04
      },
      {
        "slug": "gastrocnemius-medial",
        "share": 0.04
      },
      {
        "slug": "soleus",
        "share": 0.04
      }
    ],
    "description": "Stand with your torso upright holding two dumbbells in your hands by your sides. This will be your starting position. Step backward with your right leg around two feet or so from the left foot and lower your upper body down, while keeping the torso upright and maintaining balance. Inhale as you go down.",
    "imageUrl": "https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Dumbbell_Rear_Lunge/0.jpg"
  }
] as const satisfies readonly CatalogExercise[];
