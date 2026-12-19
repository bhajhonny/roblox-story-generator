"""Original Indian mythology story catalogue for the hybrid 3D renderer.

Stories are respectful, family-friendly retellings of well-known episodes.
The visual engine uses stylized characters and cinematic environments.
"""
import datetime

STORIES = {
    "shiva-kailash": {
        "deity": "shiva",
        "title_hi": "कैलाश पर महादेव का शांत संदेश",
        "title_en": "A Lesson of Calm from Lord Shiva",
        "description_hi": "कैलाश पर्वत की एक पौराणिक, सम्मानपूर्ण और प्रेरक यात्रा।",
        "description_en": "A respectful, uplifting mythological journey to Mount Kailash.",
        "places": ["kailash", "cave", "lake", "temple", "kailash", "kailash",
                   "forest", "river", "temple", "kailash", "lake", "kailash"],
        "props": ["trident", "damaru", "mountain", "lotus", "trident", "damaru",
                  "deer", "river", "diya", "trident", "lotus", "aura"],
        "hi": [
            "हिमालय की ऊँची चोटियों के बीच, कैलाश पर महादेव ध्यान में लीन थे।",
            "तभी एक छोटी नदी का रास्ता पत्थरों से रुक गया, और वन के जीव परेशान हो गए।",
            "नंदी ने विनम्रता से महादेव को पूरी बात बताई, और सबकी चिंता सामने रखी।",
            "महादेव ने आँखें खोलीं, उनके शांत चेहरे पर करुणा और धैर्य झलक रहा था।",
            "उन्होंने त्रिशूल उठाया, लेकिन क्रोध नहीं किया; पहले समस्या को ध्यान से समझा।",
            "एक हल्के संकेत से बड़े पत्थर हटे, और पानी फिर से बहने लगा।",
            "प्यासे हिरण, पक्षी और वन के जीव नदी के किनारे लौट आए।",
            "गंगा की निर्मल धारा चमकी, और हिमालय की घाटी फिर से हरी दिखने लगी।",
            "महादेव ने डमरू बजाया, जिसकी गूँज पूरी घाटी में मधुरता से फैल गई।",
            "गणों ने पूछा, सबसे बड़ी शक्ति क्या है? महादेव ने मुस्कराकर उत्तर दिया।",
            "उन्होंने कहा, सच्ची शक्ति वही है जो रक्षा करे, संतुलन बनाए और अहंकार से दूर रहे।",
            "कैलाश पर फिर शांति छा गई, और सभी ने करुणा का महत्व समझा।",
        ],
        "en": [
            "Among the tallest Himalayan peaks, Lord Shiva meditated peacefully on Mount Kailash.",
            "A small river became blocked by stones, and the forest creatures grew worried.",
            "Nandi gently explained the problem and shared the creatures' concern with Shiva.",
            "Shiva opened his eyes, his expression calm, compassionate, and full of patience.",
            "He lifted his trident, but did not act in anger; he first understood the problem.",
            "With a gentle gesture, the great stones moved and the water flowed again.",
            "Thirsty deer, birds, and forest creatures returned to the riverbank.",
            "The clear stream shimmered, and the Himalayan valley looked green once more.",
            "Shiva played his damaru, and its gentle rhythm echoed across the valley.",
            "The ganas asked, what is the greatest strength? Shiva smiled and answered.",
            "True strength protects, preserves balance, and never needs arrogance.",
            "Peace returned to Kailash, and everyone remembered the value of compassion.",
        ],
    },
    "hanuman-sanjeevani": {
        "deity": "hanuman",
        "title_hi": "हनुमान जी और संजीवनी पर्वत",
        "title_en": "Hanuman and the Sanjeevani Mountain",
        "description_hi": "हनुमान जी की भक्ति, साहस और सेवा की प्रेरक कथा।",
        "description_en": "An uplifting retelling of Hanuman's devotion, courage, and service.",
        "places": ["forest", "camp", "mountain", "sky", "mountain", "sky",
                   "forest", "camp", "mountain", "sky", "camp", "sunrise"],
        "props": ["gada", "bow", "herbs", "clouds", "mountain", "aura",
                  "herbs", "diya", "mountain", "clouds", "gada", "sun"],
        "hi": [
            "लंका के युद्ध के बाद, लक्ष्मण जी मूर्छित थे और शिविर में सभी चिंतित थे।",
            "वैद्य ने बताया, दूर पर्वत पर संजीवनी बूटी ही आशा की किरण है।",
            "हनुमान जी ने प्रभु राम को प्रणाम किया और सेवा का संकल्प लिया।",
            "उन्होंने अपनी गदा संभाली और विशाल छलाँग लगाकर आकाश की ओर उड़ चले।",
            "नीचे जंगल, नदियाँ और पर्वत पीछे छूटते गए, पर उनका ध्यान लक्ष्य पर था।",
            "रात गहरी थी, फिर भी भक्ति और साहस ने उनका मार्ग रोशन रखा।",
            "वे द्रोणगिरि पहुँचे, जहाँ अनेक औषधियाँ चमकती हुई दिखाई दे रही थीं।",
            "सही बूटी पहचानना कठिन था, इसलिए हनुमान जी ने पूरा पर्वत उठाने का निश्चय किया।",
            "पर्वत को उठाकर वे फिर आकाश में उड़े, और तेज़ हवा बादलों को चीरती गई।",
            "शिविर में लौटकर वैद्य ने औषधि तैयार की और लक्ष्मण जी को जीवनदान मिला।",
            "प्रभु राम ने हनुमान जी को गले लगाया; हनुमान जी ने सेवा को अपना सौभाग्य माना।",
            "सूर्योदय के साथ सबने सीखा, निस्वार्थ भक्ति असंभव को भी संभव बना देती है।",
        ],
        "en": [
            "After the battle in Lanka, Lakshmana lay unconscious and the camp was worried.",
            "The healer explained that a life-restoring herb on a distant mountain was their hope.",
            "Hanuman bowed to Lord Rama and promised to serve without hesitation.",
            "Holding his gada, Hanuman made a mighty leap and soared into the sky.",
            "Forests, rivers, and mountains passed below, but his focus never left the mission.",
            "Night grew darker, yet devotion and courage kept his path clear.",
            "He reached Dronagiri, where many healing herbs shimmered across the mountain.",
            "Unable to identify the exact herb, Hanuman decided to carry the whole mountain.",
            "He lifted the mountain and flew back, cutting through the clouds and wind.",
            "At the camp, the healer prepared the medicine and Lakshmana recovered.",
            "Lord Rama embraced Hanuman, who considered selfless service his greatest honour.",
            "At sunrise, everyone learned that devotion can make the impossible possible.",
        ],
    },
    "krishna-govardhan": {
        "deity": "krishna",
        "title_hi": "श्रीकृष्ण और गोवर्धन पर्वत",
        "title_en": "Krishna and Govardhan Hill",
        "description_hi": "श्रीकृष्ण की करुणा और प्रकृति की रक्षा का प्रेरक प्रसंग।",
        "description_en": "A respectful retelling of Krishna's compassion and protection of nature.",
        "places": ["vrindavan", "village", "temple", "sky", "village", "hill",
                   "hill", "village", "hill", "river", "village", "sunrise"],
        "props": ["flute", "cow", "lotus", "clouds", "flute", "mountain",
                  "mountain", "diya", "mountain", "river", "flute", "sun"],
        "hi": [
            "वृंदावन की सुबह थी, श्रीकृष्ण अपनी मधुर बाँसुरी बजा रहे थे।",
            "गाँव के लोग पर्वत, पेड़ों और गायों के साथ अपना जीवन बिताते थे।",
            "कृष्ण ने सबको समझाया, प्रकृति हमारी रक्षा करती है, इसलिए उसका सम्मान करो।",
            "तभी आकाश में घने बादल छा गए और तेज़ वर्षा शुरू हो गई।",
            "गाँव के लोग घबराए, गायें और बच्चे सुरक्षित जगह खोजने लगे।",
            "कृष्ण ने सबको गोवर्धन पर्वत की ओर आने का संकेत दिया।",
            "उन्होंने अपनी छोटी उँगली पर गोवर्धन पर्वत उठाकर सबको आश्रय दिया।",
            "ग्वाल-बाल, परिवार और गायें पर्वत के नीचे सुरक्षित एकत्र हो गए।",
            "कृष्ण मुस्कराते रहे, और सबने मिलकर धैर्य और विश्वास बनाए रखा।",
            "वर्षा थमी, नदी शांत हुई और बादलों के बीच से सूरज निकल आया।",
            "गाँव वालों ने कृष्ण का धन्यवाद किया और प्रकृति के प्रति अपना प्रेम दोहराया।",
            "वृंदावन में फिर बाँसुरी गूँजी, और सबने एकता तथा करुणा का संदेश अपनाया।",
        ],
        "en": [
            "It was morning in Vrindavan, and Krishna played his sweet flute.",
            "The villagers lived alongside the hills, trees, rivers, and their beloved cows.",
            "Krishna reminded everyone that nature protects us, and deserves our care.",
            "Dark clouds gathered in the sky, and a powerful rainstorm began.",
            "The villagers grew worried as children and cows searched for shelter.",
            "Krishna gently guided everyone toward Govardhan Hill.",
            "With his little finger, Krishna lifted Govardhan Hill and offered shelter to all.",
            "Families, cowherd friends, and cows gathered safely beneath the hill.",
            "Krishna smiled as everyone stayed patient and trusted one another.",
            "The rain slowed, the river calmed, and sunlight returned between the clouds.",
            "The villagers thanked Krishna and renewed their promise to care for nature.",
            "Flute music filled Vrindavan again, carrying a message of unity and compassion.",
        ],
    },
}

def build_story(make_beat, topic="", english=False):
    keys = list(STORIES)
    requested = (topic or "").strip().lower()
    day = datetime.date.today().timetuple().tm_yday
    selected = requested if requested in STORIES else keys[day % len(keys)]
    data = STORIES[selected]
    texts = data["en" if english else "hi"]
    places = data["places"]
    props = data["props"]
    legacy_locations = ["street", "park", "rooftop", "cinema", "kitchen", "classroom",
                        "bedroom", "park", "street", "rooftop", "temple", "park"]
    beats = []
    for i, text in enumerate(texts):
        base = make_beat(
            f"myth_{i + 1:02d}", text, legacy_locations[i], 
            ["wide", "medium", "push", "close"][i % 4],
            ["idle", "walk", "point", "cheer"][i % 4],
            ["determined", "normal", "happy", "determined"][i % 4],
            counter=i + 1 if i < 8 else None,
            teleport_at=None,
            huss_from=(-0.5 + (i % 3) * 0.45, 0),
            huss_to=(0.4 - (i % 3) * 0.25, 0),
            lights_on=(i % 5 != 3),
        )
        base.update({
            "deity": data["deity"],
            "place": places[i],
            "prop": props[i],
            "cameraMove": ["establish", "push", "orbit", "track"][i % 4],
            "mood": ["wonder", "concern", "hope", "triumph"][i % 4],
            "action": ["idle", "gesture", "walk", "raise_prop"][i % 4],
        })
        beats.append(base)
    english_suffix = " | AI-generated mythological animation." if english else " | AI से निर्मित पौराणिक एनिमेशन।"
    return {
        "storyId": selected,
        "deity": data["deity"],
        "title": data["title_en" if english else "title_hi"],
        "description": data["description_en" if english else "description_hi"] + english_suffix,
        "hashtags": ["#IndianMythology", "#IndianGods", "#Mythology", "#Shorts",
                     "#HindiStories" if not english else "#EnglishStories"],
        "beats": beats,
        "selection": {"requestedTopic": requested, "selectedTopic": selected,
                      "mode": "explicit" if requested in STORIES else "daily-rotation",
                      "dayOfYear": day if not requested else None},
    }
