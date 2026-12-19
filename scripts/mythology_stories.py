"""Original Indian mythology story catalogue for the hybrid 3D renderer.

Stories are respectful, family-friendly retellings of well-known episodes.
The visual engine uses stylized characters and cinematic environments.
"""
import datetime
import secrets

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
    "shiva-ganga": {
        "deity": "shiva",
        "title_hi": "महादेव और माँ गंगा की पावन धारा",
        "title_en": "Shiva and the Sacred River",
        "description_hi": "महादेव की करुणा और जीवनदायिनी जलधारा का प्रेरक प्रसंग।",
        "description_en": "A respectful story of Shiva's compassion and the life-giving river.",
        "places": ["kailash", "river", "cave", "river", "forest", "temple", "river", "kailash", "lake", "temple", "kailash", "kailash"],
        "props": ["trident", "river", "damaru", "lotus", "deer", "diya", "river", "aura", "lotus", "damaru", "trident", "aura"],
        "hi": [
            "हिमालय में तपस्या के समय महादेव ने धरती की प्यास और जीवों की पुकार सुनी।",
            "माँ गंगा की प्रचंड धारा को धरती पर सँभालकर लाने की प्रार्थना की गई।",
            "महादेव ने करुणा से अपनी जटाओं में उस दिव्य वेग को धारण किया।",
            "जटाओं से गंगा की निर्मल धाराएँ धीरे-धीरे धरती की ओर बहने लगीं।",
            "सूखी धरती को जल मिला और वन के जीवों में फिर आशा जागी।",
            "ऋषियों ने नदी के तट पर दीप जलाकर कृतज्ञता व्यक्त की।",
            "महादेव ने सबको जल का सम्मान और संरक्षण करने का संदेश दिया।",
            "नदी के किनारे हरियाली लौटी और पक्षियों का मधुर कलरव गूँज उठा।",
            "नंदी ने पूछा, प्रभु, सेवा का सच्चा अर्थ क्या है?",
            "महादेव बोले, जो जीवन बचाए और सबका कल्याण करे वही सेवा है।",
            "सबने मिलकर नदी को स्वच्छ रखने और प्रकृति की रक्षा का संकल्प लिया।",
            "आओ प्रेम से स्मरण करें, ॐ नमः शिवाय, हर हर महादेव।"
        ],
        "en": [
            "While meditating in the Himalayas, Shiva heard the earth and its creatures calling for water.",
            "The sacred river needed a path to reach the world without overwhelming it.",
            "With compassion, Shiva received the mighty flow within his matted locks.",
            "From his locks, gentle streams of the river flowed down to the earth.",
            "The thirsty land received water, and hope returned to the forest creatures.",
            "Sages lit lamps beside the river in gratitude.",
            "Shiva reminded everyone to respect and protect every source of water.",
            "Green life returned to the riverbank, and birds began to sing.",
            "Nandi asked, what is the true meaning of service?",
            "Shiva answered, service protects life and brings wellbeing to all.",
            "Everyone promised to keep the river clean and care for nature.",
            "Together they remembered the sacred name of Shiva."
        ]
    },
    "shiva-neelkanth": {
        "deity": "shiva",
        "title_hi": "नीलकंठ महादेव का त्याग",
        "title_en": "The Sacrifice of Neelkanth",
        "description_hi": "नीलकंठ महादेव के त्याग, धैर्य और लोक-कल्याण की कथा।",
        "description_en": "A respectful retelling of Shiva's patience and selfless protection.",
        "places": ["ocean", "kailash", "ocean", "sky", "kailash", "cave", "temple", "lake", "kailash", "forest", "temple", "kailash"],
        "props": ["clouds", "trident", "aura", "lotus", "damaru", "trident", "diya", "lotus", "aura", "deer", "damaru", "trident"],
        "hi": [
            "समुद्र मंथन के समय एक भयंकर विष प्रकट हुआ और सब चिंतित हो उठे।",
            "उस विष से संसार को संकट था, इसलिए देवताओं ने महादेव से प्रार्थना की।",
            "महादेव ने सबकी रक्षा के लिए विष को अपने कंठ में धारण किया।",
            "उनका कंठ नीला हो गया और वे नीलकंठ कहलाए।",
            "माता पार्वती ने प्रेम से उनका साथ दिया और सबका भय दूर हुआ।",
            "महादेव ने धैर्य रखा और विष को संसार में फैलने नहीं दिया।",
            "देवताओं ने उनके त्याग को प्रणाम किया और कृतज्ञता प्रकट की।",
            "कैलाश पर शांति लौटी और सबने मिलकर मंगल की कामना की।",
            "महादेव ने सिखाया कि शक्ति का अर्थ दूसरों की रक्षा करना है।",
            "त्याग, संयम और करुणा से कठिन समय भी पार हो सकता है।",
            "सबने प्रेम, शांति और एक-दूसरे की सहायता का संकल्प लिया।",
            "भक्ति से बोलें, ॐ नमः शिवाय, हर हर महादेव।"
        ],
        "en": [
            "During the churning of the cosmic ocean, a terrible poison appeared and all were afraid.",
            "The poison threatened the worlds, so the devas prayed to Lord Shiva.",
            "To protect creation, Shiva held the poison in his throat.",
            "His throat turned blue, and he became known as Neelkanth.",
            "Goddess Parvati stood beside him with love, and fear began to fade.",
            "Shiva remained calm and kept the poison from spreading through creation.",
            "The devas bowed in gratitude for his sacrifice.",
            "Peace returned to Kailash, and everyone wished wellbeing for all.",
            "Shiva taught that true strength means protecting others.",
            "Patience, selflessness, and compassion help us face difficult times.",
            "Everyone promised to choose peace and help one another.",
            "Together they remembered Shiva with devotion."
        ]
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

# Alternate Hanuman episodes make every default generation a fresh story.
_base_hanuman = STORIES["hanuman-sanjeevani"]
STORIES["hanuman-ramdoot"] = {
    **_base_hanuman,
    "title_hi": "हनुमान जी बने प्रभु राम के दूत",
    "title_en": "Hanuman Carries Rama's Message",
    "description_hi": "हनुमान जी की बुद्धिमानी, विनम्रता और प्रभु राम के प्रति अटूट भक्ति की कथा।",
    "description_en": "A respectful retelling of Hanuman's wisdom, humility, and devotion.",
    "places": ["forest","mountain","forest","river","forest","cave","forest","mountain","sky","forest","camp","sunrise"],
    "props": ["gada","bow","lotus","clouds","herbs","aura","lotus","mountain","clouds","bow","gada","sun"],
    "hi": [
        "प्रभु राम ने हनुमान जी को माता सीता का पता लगाने का दायित्व सौंपा।",
        "हनुमान जी ने विनम्रता से प्रणाम किया और वानर दल के साथ यात्रा शुरू की।",
        "घने वन में पेड़ों पर बंदर कूदते और पत्तों के बीच पक्षी गाते थे।",
        "दल एक विशाल नदी के किनारे पहुँचा और आगे का मार्ग खोजने लगा।",
        "हनुमान जी ने सबको धैर्य रखने और एक-दूसरे की सहायता करने को कहा।",
        "एक पर्वतीय गुफा के पास उन्हें दूर से आती आशा की सूचना मिली।",
        "हनुमान जी ने अपनी शक्ति को याद किया और समुद्र पार करने का निश्चय किया।",
        "उन्होंने पर्वत से ऊँची छलाँग लगाई और आकाश में उड़ चले।",
        "बादलों और पक्षियों के बीच उनका मन प्रभु राम के संदेश पर केंद्रित रहा।",
        "उन्होंने माता सीता को प्रभु राम की अंगूठी और उनका संदेश पहुँचाया।",
        "माता सीता को आशा मिली और हनुमान जी लौटकर प्रभु राम के पास आए।",
        "सबने सीखा कि सच्ची शक्ति सेवा, साहस और विनम्रता में होती है।"
    ],
    "en": [
        "Lord Rama entrusted Hanuman with the mission of finding Mother Sita.",
        "Hanuman bowed humbly and began the journey with the vanara team.",
        "Monkeys leapt through the forest trees while birds sang among the leaves.",
        "The team reached a great river and searched for the way ahead.",
        "Hanuman reminded everyone to stay patient and help one another.",
        "Near a mountain cave, they heard a hopeful clue from far away.",
        "Hanuman remembered his strength and prepared to cross the ocean.",
        "He leapt from the mountain and soared into the open sky.",
        "Between clouds and birds, his thoughts stayed with Rama's message.",
        "He delivered Rama's ring and reassuring message to Mother Sita.",
        "Sita found new hope, and Hanuman returned to Lord Rama.",
        "Everyone learned that true strength combines service, courage, and humility."
    ]
}
STORIES["hanuman-lanka-message"] = {
    **_base_hanuman,
    "title_hi": "हनुमान जी का साहस और राम नाम",
    "title_en": "Hanuman's Courage and the Name of Rama",
    "description_hi": "राम नाम के सहारे कठिन यात्रा पूरी करने की प्रेरक कथा।",
    "description_en": "An uplifting story of courage guided by devotion to Rama.",
    "places": ["forest","mountain","sky","forest","cave","forest","mountain","sky","camp","forest","camp","sunrise"],
    "props": ["gada","clouds","sun","herbs","aura","bow","mountain","clouds","lotus","gada","bow","sun"],
    "hi": [
        "वन में प्रभु राम का नाम लेते हुए हनुमान जी ने कठिन यात्रा शुरू की।",
        "ऊँचे पर्वत और गहरी घाटियाँ उनके रास्ते में आईं, पर वे नहीं रुके।",
        "उन्होंने विशाल छलाँग लगाई और बादलों के ऊपर से उड़ने लगे।",
        "जंगल के बंदर और पक्षी उन्हें देखकर उत्साह से पुकारने लगे।",
        "एक शांत गुफा में उन्होंने रुककर अगले कदम की योजना बनाई।",
        "हनुमान जी ने सबको याद दिलाया कि बुद्धि और धैर्य भी शक्ति हैं।",
        "उन्होंने पर्वत की चोटी से दूर तक फैले मार्ग को देखा।",
        "राम नाम का स्मरण कर वे फिर आकाश में आगे बढ़े।",
        "शिविर में लौटकर उन्होंने प्रभु राम को अपना समाचार सुनाया।",
        "सभी साथियों ने मिलकर आगे की सेवा का संकल्प लिया।",
        "प्रभु राम ने हनुमान जी की निष्ठा और विनम्रता की सराहना की।",
        "कथा सिखाती है कि भक्ति से साहस और सेवा को दिशा मिलती है।"
    ],
    "en": [
        "Remembering Lord Rama, Hanuman began a challenging journey through the forest.",
        "High mountains and deep valleys appeared along the path, but he continued.",
        "He made a mighty leap and flew high above the clouds.",
        "Forest monkeys and birds called out with excitement as he passed.",
        "Inside a quiet cave, he paused to plan the next step.",
        "Hanuman reminded his companions that wisdom and patience are strengths too.",
        "From a mountain peak, he looked across the long road ahead.",
        "Remembering Rama, he rose into the sky and continued onward.",
        "Back at the camp, he shared his news with Lord Rama.",
        "The companions promised to continue serving together.",
        "Rama praised Hanuman's loyalty, courage, and humility.",
        "The story reminds us that devotion can guide courage toward service."
    ]
}

def build_story(make_beat, topic="", english=False, deity_filter=None):
    keys = [key for key, item in STORIES.items() if deity_filter is None or item["deity"] == deity_filter]
    if not keys:
        raise ValueError(f"No mythology stories found for deity: {deity_filter}")
    requested = (topic or "").strip().lower()
    day = datetime.date.today().timetuple().tm_yday
    selected = requested if requested in keys else secrets.choice(keys)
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
            "action": (
                (["idle", "gesture", "walk", "fly", "fly", "fly",
                  "walk", "raise_prop", "fly", "walk", "cheer", "idle"][i]
                 if data["deity"] == "hanuman" else
                 ["idle", "gesture", "walk", "gesture", "raise_prop", "gesture",
                  "walk", "gesture", "raise_prop", "walk", "gesture", "idle"][i])
            ),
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
                      "mode": "explicit" if requested in keys else "random-per-run",
                      "dayOfYear": None},
    }
